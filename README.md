# 玉石去皮加工机械臂轨迹仿真系统

## 项目结构

```
aa8/
├── arm-calc/          # Python 轨迹计算端
│   ├── main.py       # 轨迹计算核心服务
│   └── requirements.txt
├── arm-bridge/        # Go 语言消息转发服务
│   ├── main.go       # 消息转发和 WebSocket 服务
│   └── go.mod
├── arm-v3d/           # 前端 Three.js 3D 仿真界面
│   ├── index.html    # 主页面
│   ├── styles.css    # 样式文件
│   └── app.js        # Three.js 3D 场景和交互逻辑
└── start.sh          # 一键启动脚本
```

## 系统架构

```
┌─────────────┐     HTTP/JSON      ┌─────────────┐    WebSocket     ┌─────────────┐
│  arm-calc   │ ◄────────────────► │  arm-bridge │ ◄──────────────► │  arm-v3d    │
│  (Python)   │    轨迹计算请求     │   (Go)      │   实时轨迹数据    │ (Three.js)  │
└─────────────┘                     └─────────────┘                  └─────────────┘
     端口: 5000                         端口: 8080                       浏览器
```

## 功能说明

### arm-calc (轨迹计算端)
- 生成玉石原石的粗糙 3D 轮廓数据
- 计算安全打磨轨迹，确保不磨坏玉肉
- 考虑安全余量和磨头半径
- 提供轨迹点、关节角度计算等 API

### arm-bridge (消息转发服务)
- 从 arm-calc 获取轨迹数据
- 通过 WebSocket 实时转发轨迹数据到前端
- 提供 REST API 代理服务
- 缓存轨迹数据，定期更新

### arm-v3d (3D 仿真界面)
- Three.js 渲染的 3D 机械臂模型
- 玉石原石可视化（粗糙表面和玉肉边界）
- 实时显示机械臂沿轨迹移动
- 控制面板：连接/断开、开始/暂停/重置、显示选项、速度调节

## API 接口

### arm-calc (端口 5000)

| 接口 | 方法 | 说明 |
|------|------|------|
| `/api/trajectory` | GET | 获取完整轨迹数据 |
| `/api/trajectory/waypoints` | GET | 获取路点数据 |
| `/api/trajectory/point/:index` | GET | 获取指定轨迹点 |
| `/api/arm/forward` | POST | 正向运动学计算 |
| `/api/stone/surface` | GET | 获取石头表面数据 |
| `/api/health` | GET | 健康检查 |

### arm-bridge (端口 8080)

| 接口 | 方法 | 说明 |
|------|------|------|
| `/ws` | WebSocket | WebSocket 连接 |
| `/api/trajectory` | GET | 代理获取轨迹数据 |
| `/api/trajectory/waypoints` | GET | 代理获取路点数据 |
| `/api/trajectory/point/:index` | GET | 代理获取指定点 |
| `/api/stone/surface` | GET | 代理获取石头表面 |
| `/api/arm/forward` | POST | 代理正向运动学 |
| `/api/bridge/stream` | GET | SSE 轨迹流 |
| `/api/health` | GET | 健康检查 |

## 快速启动

### 方式一：一键启动脚本

```bash
./start.sh
```

### 方式二：手动启动

1. 启动 arm-calc:
```bash
cd arm-calc
pip install flask flask-cors
python main.py
```

2. 启动 arm-bridge:
```bash
cd arm-bridge
go mod download
go run main.go
```

3. 打开前端界面:
```bash
# 方式一：直接在浏览器打开
open arm-v3d/index.html

# 方式二：使用本地 HTTP 服务器
cd arm-v3d
python3 -m http.server 3000
# 然后访问 http://localhost:3000
```

## 使用说明

1. 启动所有服务后，在浏览器中打开前端界面
2. 点击「连接到 Bridge」按钮建立 WebSocket 连接
3. 点击「开始仿真」按钮，机械臂将沿轨迹移动
4. 可以调节仿真速度滑块改变移动速度
5. 使用鼠标拖拽旋转视角，滚轮缩放
6. 可以通过复选框切换显示选项

## 技术栈

- **arm-calc**: Python + Flask
- **arm-bridge**: Go + Gin + Gorilla WebSocket
- **arm-v3d**: HTML5 + CSS3 + JavaScript + Three.js

## 轨迹计算原理

系统使用以下策略确保安全打磨：

1. 根据原石粗糙表面点，找到对应的玉肉边界点
2. 计算从玉肉边界到粗糙表面的法线方向
3. 在法线方向上偏移安全余量 + 磨头半径
4. 按步进距离采样生成轨迹点
5. 使用逆运动学计算机械臂关节角度
