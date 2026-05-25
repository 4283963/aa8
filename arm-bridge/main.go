package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

var (
	upgrader = websocket.Upgrader{
		CheckOrigin: func(r *http.Request) bool {
			return true
		},
		HandshakeTimeout: 10 * time.Second,
		ReadBufferSize:   1024,
		WriteBufferSize:  1024,
	}
	clients   = make(map[*websocket.Conn]bool)
	clientsMu sync.RWMutex
	broadcast = make(chan []byte, 256)
	
	trajectoryCache []TrajectoryPoint
	cacheMu         sync.RWMutex
)

type TrajectoryPoint struct {
	X          float64 `json:"x"`
	Y          float64 `json:"y"`
	Z          float64 `json:"z"`
	NX         float64 `json:"nx"`
	NY         float64 `json:"ny"`
	NZ         float64 `json:"nz"`
	Roughness  float64 `json:"roughness"`
	Depth      float64 `json:"depth"`
	ToolSpeed  float64 `json:"tool_speed"`
	Collision  bool    `json:"collision"`
}

type Waypoint struct {
	Index int     `json:"index"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
	Z     float64 `json:"z"`
}

type TrajectoryResponse struct {
	Status         string            `json:"status"`
	PointCount     int               `json:"point_count"`
	CollisionCount int               `json:"collision_count"`
	HasCollision   bool              `json:"has_collision"`
	Trajectory     []TrajectoryPoint `json:"trajectory"`
}

type WSMessage struct {
	Type string      `json:"type"`
	Data interface{} `json:"data"`
}

func main() {
	fmt.Println("============================================================")
	fmt.Println("ARM-BRIDGE: 消息转发服务")
	fmt.Println("============================================================")
	
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	
	router.Use(gin.Logger())
	router.Use(gin.Recovery())
	
	router.Use(cors.New(cors.Config{
		AllowOrigins: []string{
			"http://localhost:3000",
			"http://localhost:8080",
			"http://127.0.0.1:3000",
			"http://127.0.0.1:8080",
			"*",
		},
		AllowMethods: []string{
			"GET",
			"POST",
			"PUT",
			"DELETE",
			"PATCH",
			"OPTIONS",
		},
		AllowHeaders: []string{
			"Origin",
			"Content-Type",
			"Accept",
			"Authorization",
			"X-Requested-With",
			"X-Forwarded-For",
		},
		ExposeHeaders: []string{
			"Content-Length",
			"Content-Type",
		},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))
	
	router.Use(func(c *gin.Context) {
		c.Writer.Header().Set("Access-Control-Allow-Origin", "*")
		c.Writer.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		c.Writer.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		c.Writer.Header().Set("Access-Control-Max-Age", "86400")
		
		if c.Request.Method == "OPTIONS" {
			c.AbortWithStatus(http.StatusNoContent)
			return
		}
		
		c.Next()
	})
	
	router.GET("/ws", handleWebSocket)
	
	router.GET("/api/trajectory", handleGetTrajectory)
	router.GET("/api/trajectory/waypoints", handleGetWaypoints)
	router.GET("/api/trajectory/point/:index", handleGetTrajectoryPoint)
	router.GET("/api/stone/surface", handleGetStoneSurface)
	router.POST("/api/arm/forward", handleForwardKinematics)
	router.GET("/api/health", handleHealth)
	
	router.GET("/api/bridge/stream", handleBridgeStream)
	
	go handleBroadcasts()
	go fetchTrajectoryPeriodically()
	
	fmt.Println("服务启动中...")
	fmt.Println("WebSocket: ws://localhost:8080/ws")
	fmt.Println("REST API: http://localhost:8080/api/")
	fmt.Println("CORS: 已启用跨域访问")
	fmt.Println("------------------------------------------------------------")
	
	if err := router.Run(":8080"); err != nil {
		log.Fatalf("启动服务失败: %v", err)
	}
}

func handleWebSocket(c *gin.Context) {
	conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
	if err != nil {
		log.Printf("WebSocket 升级失败: %v", err)
		return
	}
	
	clientsMu.Lock()
	clients[conn] = true
	clientsMu.Unlock()
	
	log.Printf("新客户端连接, 当前连接数: %d", len(clients))
	
	defer func() {
		clientsMu.Lock()
		delete(clients, conn)
		clientsMu.Unlock()
		conn.Close()
		log.Printf("客户端断开, 当前连接数: %d", len(clients))
	}()
	
	welcomeMsg := WSMessage{
		Type: "connected",
		Data: map[string]interface{}{
			"message":   "已连接到 arm-bridge 服务",
			"timestamp": time.Now().Unix(),
		},
	}
	msgBytes, _ := json.Marshal(welcomeMsg)
	conn.WriteMessage(websocket.TextMessage, msgBytes)
	
	if len(trajectoryCache) > 0 {
		cacheMsg := WSMessage{
			Type: "trajectory_data",
			Data: trajectoryCache,
		}
		cacheBytes, _ := json.Marshal(cacheMsg)
		conn.WriteMessage(websocket.TextMessage, cacheBytes)
	}
	
	for {
		_, _, err := conn.ReadMessage()
		if err != nil {
			break
		}
	}
}

func handleBroadcasts() {
	for {
		message := <-broadcast
		clientsMu.RLock()
		for client := range clients {
			err := client.WriteMessage(websocket.TextMessage, message)
			if err != nil {
				log.Printf("广播消息失败: %v", err)
			}
		}
		clientsMu.RUnlock()
	}
}

func fetchTrajectoryPeriodically() {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	
	fetchTrajectory()
	
	for range ticker.C {
		fetchTrajectory()
	}
}

func fetchTrajectory() {
	resp, err := http.Get("http://localhost:5000/api/trajectory")
	if err != nil {
		log.Printf("从 arm-calc 获取轨迹失败: %v", err)
		return
	}
	defer resp.Body.Close()
	
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		log.Printf("读取响应失败: %v", err)
		return
	}
	
	var trajectoryResp TrajectoryResponse
	if err := json.Unmarshal(body, &trajectoryResp); err != nil {
		log.Printf("解析轨迹响应失败: %v", err)
		return
	}
	
	cacheMu.Lock()
	trajectoryCache = trajectoryResp.Trajectory
	cacheMu.Unlock()
	
	collisionCount := 0
	for _, point := range trajectoryCache {
		if point.Collision {
			collisionCount++
		}
	}
	
	msg := WSMessage{
		Type: "trajectory_update",
		Data: map[string]interface{}{
			"point_count":     len(trajectoryCache),
			"collision_count": collisionCount,
			"has_collision":   collisionCount > 0,
			"trajectory":      trajectoryCache,
		},
	}
	msgBytes, _ := json.Marshal(msg)
	broadcast <- msgBytes
	
	log.Printf("轨迹数据已更新, 点数: %d, 碰撞点: %d", len(trajectoryCache), collisionCount)
}

func handleGetTrajectory(c *gin.Context) {
	cacheMu.RLock()
	defer cacheMu.RUnlock()
	
	if len(trajectoryCache) == 0 {
		fetchTrajectory()
	}
	
	collisionCount := 0
	for _, point := range trajectoryCache {
		if point.Collision {
			collisionCount++
		}
	}
	
	c.JSON(http.StatusOK, gin.H{
		"status":          "success",
		"point_count":     len(trajectoryCache),
		"collision_count": collisionCount,
		"has_collision":   collisionCount > 0,
		"trajectory":      trajectoryCache,
	})
}

func handleGetWaypoints(c *gin.Context) {
	resp, err := http.Get("http://localhost:5000/api/trajectory/waypoints")
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"status":  "error",
			"message": fmt.Sprintf("从 arm-calc 获取路点失败: %v", err),
		})
		return
	}
	defer resp.Body.Close()
	
	body, _ := io.ReadAll(resp.Body)
	c.Data(http.StatusOK, "application/json", body)
}

func handleGetTrajectoryPoint(c *gin.Context) {
	index := c.Param("index")
	
	resp, err := http.Get(fmt.Sprintf("http://localhost:5000/api/trajectory/point/%s", index))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"status":  "error",
			"message": fmt.Sprintf("获取轨迹点失败: %v", err),
		})
		return
	}
	defer resp.Body.Close()
	
	body, _ := io.ReadAll(resp.Body)
	c.Data(http.StatusOK, "application/json", body)
}

func handleGetStoneSurface(c *gin.Context) {
	surfaceType := c.DefaultQuery("type", "rough")
	
	resp, err := http.Get(fmt.Sprintf("http://localhost:5000/api/stone/surface?type=%s", surfaceType))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"status":  "error",
			"message": fmt.Sprintf("获取石头表面数据失败: %v", err),
		})
		return
	}
	defer resp.Body.Close()
	
	body, _ := io.ReadAll(resp.Body)
	c.Data(http.StatusOK, "application/json", body)
}

func handleForwardKinematics(c *gin.Context) {
	var requestBody map[string]interface{}
	if err := c.ShouldBindJSON(&requestBody); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{
			"status":  "error",
			"message": "无效的请求体",
		})
		return
	}
	
	bodyBytes, _ := json.Marshal(requestBody)
	
	resp, err := http.Post(
		"http://localhost:5000/api/arm/forward",
		"application/json",
		bytes.NewReader(bodyBytes),
	)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{
			"status":  "error",
			"message": fmt.Sprintf("正向运动学计算失败: %v", err),
		})
		return
	}
	defer resp.Body.Close()
	
	body, _ := io.ReadAll(resp.Body)
	c.Data(http.StatusOK, "application/json", body)
}

func handleBridgeStream(c *gin.Context) {
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("Access-Control-Allow-Origin", "*")
	
	c.SSEvent("connected", map[string]interface{}{
		"message":   "已连接到 arm-bridge 流",
		"timestamp": time.Now().Unix(),
	})
	
	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		return
	}
	
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	
	pointIndex := 0
	
	for range ticker.C {
		cacheMu.RLock()
		if pointIndex >= len(trajectoryCache) {
			pointIndex = 0
		}
		
		if len(trajectoryCache) > 0 {
			point := trajectoryCache[pointIndex]
			c.SSEvent("trajectory_point", map[string]interface{}{
				"index": pointIndex,
				"point": point,
			})
			flusher.Flush()
			pointIndex++
		}
		cacheMu.RUnlock()
	}
}

func handleHealth(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"status":       "healthy",
		"service":      "arm-bridge",
		"timestamp":    time.Now().Unix(),
		"clients":      len(clients),
		"cached_points": len(trajectoryCache),
	})
}
