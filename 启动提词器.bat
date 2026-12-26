@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 FocusPrompt 单点聚焦智能语音提词器...
echo 提示：推荐使用 Microsoft Edge 或 Google Chrome 打开以获得最佳语音识别体验。
python server.py --port 8765
pause
