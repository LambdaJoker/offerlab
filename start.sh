#!/usr/bin/env bash
# OfferLab · AI 求职兵工厂 一键启动（macOS / Linux）
set -e
cd "$(dirname "$0")"
echo "============================================"
echo "  OfferLab · AI 求职兵工厂  一键启动"
echo "============================================"

# ---- 后端 ----
cd backend
if [ ! -x ".venv/bin/python" ]; then
  echo "[后端] 创建虚拟环境..."
  python3 -m venv .venv
fi
echo "[后端] 安装依赖..."
.venv/bin/python -m pip install -q -r requirements.txt
if [ ! -f "app/.env" ]; then
  echo "[后端] 未检测到 app/.env，复制 .env.example（离线演示模式，无需 Key）"
  cp app/.env.example app/.env
fi
echo "[后端] 启动 FastAPI (http://127.0.0.1:8000) ..."
.venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 &
BACK_PID=$!

echo "[后端] 等待服务就绪..."
READY=0
for i in $(seq 1 40); do
  if curl -s -o /dev/null http://127.0.0.1:8000/api/profiles; then READY=1; break; fi
  sleep 1
done
if [ "$READY" = "1" ]; then
  echo "[后端] 预置演示数据（压力面击穿局 / HR 守住局）..."
  .venv/bin/python scripts/seed_demo.py
else
  echo "[后端] 警告：服务未就绪，跳过演示预置，可稍后手动运行 scripts/seed_demo.py"
fi
cd ..

# ---- 前端 ----
cd frontend
if [ ! -d "node_modules" ]; then
  echo "[前端] 安装依赖..."
  npm install
fi
echo "[前端] 启动 Vite (http://localhost:5173) ..."
npm run dev &
FRONT_PID=$!
cd ..

echo ""
echo "启动完成：浏览器打开 http://localhost:5173"
echo "真实模型质量：编辑 backend/app/.env 填入 DASHSCOPE_API_KEY 后重启后端。"
echo "按 Ctrl+C 停止前后端。"
trap 'kill $BACK_PID $FRONT_PID 2>/dev/null' INT TERM
wait