#!/bin/bash
# 一键启动 MemoCurve 后端
# 用法: 打开系统终端 (Terminal.app)，运行: bash start.sh

cd "$(dirname "$0")/backend"

# 杀掉旧进程
kill $(lsof -ti :8000) 2>/dev/null
sleep 0.5

echo "🚀 正在启动后端..."
python3 -m uvicorn main:app --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

sleep 2
if curl -s http://localhost:8000/ > /dev/null 2>&1; then
  echo "✅ 后端已启动: http://localhost:8000 (PID: $BACKEND_PID)"
else
  echo "❌ 后端启动失败，查看日志"
  exit 1
fi

echo ""
echo "按 Ctrl+C 停止后端"
wait $BACKEND_PID
