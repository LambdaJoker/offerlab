@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"
echo ============================================
echo   OfferLab · AI 求职兵工厂  一键启动
echo ============================================

REM ---- 后端准备 ----
cd backend
if not exist ".venv\Scripts\python.exe" (
  echo [后端] 创建虚拟环境...
  python -m venv .venv
)
echo [后端] 安装依赖...
".venv\Scripts\python.exe" -m pip install -q -r requirements.txt
if not exist "app\.env" (
  echo [后端] 未检测到 app\.env，复制 .env.example（离线演示模式，无需 Key）
  copy /y "app\.env.example" "app\.env" >nul
)
echo [后端] 启动 FastAPI (http://127.0.0.1:8000) ...
start "OfferLab-Backend" cmd /k ".venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

REM ---- 等待后端就绪后预置演示数据 ----
echo [后端] 等待服务就绪...
set READY=0
for /l %%i in (1,1,40) do (
  if !READY!==0 (
    curl -s -o nul http://127.0.0.1:8000/api/profiles && set READY=1
    if !READY!==0 timeout /t 1 /nobreak >nul
  )
)
if !READY!==1 (
  echo [后端] 预置演示数据（压力面击穿局 / HR 守住局）...
  ".venv\Scripts\python.exe" scripts\seed_demo.py
) else (
  echo [后端] 警告：服务未在预期时间内就绪，跳过演示预置，可稍后手动运行 scripts\seed_demo.py
)
cd ..

REM ---- 前端 ----
cd frontend
if not exist "node_modules" (
  echo [前端] 安装依赖...
  call npm install
)
echo [前端] 启动 Vite (http://localhost:5173) ...
start "OfferLab-Frontend" cmd /k "npm run dev"
cd ..

echo.
echo 启动完成：浏览器打开 http://localhost:5173
echo 真实模型质量：编辑 backend\app\.env 填入 DASHSCOPE_API_KEY 后重启后端。
endlocal