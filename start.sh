#!/bin/bash

echo "============================================================"
echo "  玉石去皮加工机械臂轨迹仿真系统 - 启动脚本"
echo "============================================================"
echo ""

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}[1/4] 检查 Python 环境...${NC}"

if ! command -v python3 &> /dev/null; then
    echo -e "${RED}错误: 未找到 python3${NC}"
    exit 1
fi

cd arm-calc
if [ ! -d "venv" ]; then
    echo -e "${YELLOW}创建 Python 虚拟环境...${NC}"
    python3 -m venv venv
fi

source venv/bin/activate
pip install flask flask-cors -q
cd ..

echo -e "${GREEN}Python 环境就绪${NC}"
echo ""

echo -e "${BLUE}[2/4] 检查 Go 环境...${NC}"

if ! command -v go &> /dev/null; then
    echo -e "${RED}错误: 未找到 go${NC}"
    exit 1
fi

cd arm-bridge
go mod download -x 2>&1 | head -5
cd ..

echo -e "${GREEN}Go 环境就绪${NC}"
echo ""

echo -e "${BLUE}[3/4] 启动 arm-calc (Python 轨迹计算服务)...${NC}"

cd arm-calc
source venv/bin/activate
python3 main.py &
ARM_CALC_PID=$!
cd ..

echo -e "${GREEN}arm-calc 已启动 (PID: $ARM_CALC_PID)${NC}"
echo ""

sleep 2

echo -e "${BLUE}[4/4] 启动 arm-bridge (Go 消息转发服务)...${NC}"

cd arm-bridge
go run main.go &
ARM_BRIDGE_PID=$!
cd ..

echo -e "${GREEN}arm-bridge 已启动 (PID: $ARM_BRIDGE_PID)${NC}"
echo ""

sleep 2

echo "============================================================"
echo -e "${GREEN}  所有服务已启动!${NC}"
echo "============================================================"
echo ""
echo "  arm-calc:   http://localhost:5000"
echo "  arm-bridge: http://localhost:8080"
echo "  WebSocket:  ws://localhost:8080/ws"
echo ""
echo "  前端界面: 直接在浏览器打开 arm-v3d/index.html"
echo "  或使用简单 HTTP 服务器: cd arm-v3d && python3 -m http.server 3000"
echo ""
echo "  按 Ctrl+C 停止所有服务"
echo "============================================================"

trap cleanup EXIT

cleanup() {
    echo ""
    echo -e "${YELLOW}正在停止所有服务...${NC}"
    kill $ARM_CALC_PID 2>/dev/null
    kill $ARM_BRIDGE_PID 2>/dev/null
    wait $ARM_CALC_PID 2>/dev/null
    wait $ARM_BRIDGE_PID 2>/dev/null
    echo -e "${GREEN}所有服务已停止${NC}"
}

wait
