# OfferLab · AI 求职兵工厂

> 你的简历，AI 来审。**拷打 → 补课 → 改简历 → 再拷打 → 投递**，把「你以为的掌握」打成「实测的掌握」。

![React](https://img.shields.io/badge/React-18-61dafb?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178c6?logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06b6d4?logo=tailwindcss&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.11+-3776ab?logo=python&logoColor=white)
![License](https://img.shields.io/badge/License-All_Rights_Reserved-lightgrey)

**在线演示（无需安装）**：<https://offerlab-5gxedo8kf0y.qoder.zone>

天池大赛 · StudyHack 求职全家桶赛道参赛作品。个人原创项目，演示档案均为虚构示例。

---

## 这个项目解决什么问题

大多数求职工具停在「改措辞」：把简历写得更漂亮，却不知道哪些话经不起追问。
OfferLab 反过来做——先用 AI 面试官**逐条拷打**简历，把答不上来的条目击穿、定位到具体考点，
再从**零幻觉精选库**里补课，补完一键回写简历并复测，直到防线回升。

```
① 拷打 ──▶ ② 补课 ──▶ ③ 改简历 ──▶ ④ 复测 ──▶ ⑤ 投递
   ▲                                        │
   └──────────── 击穿明细 / 防线值 ──────────┘
```

每一步都有可解释的数据：击穿了几条、缺口多少学时、防线从几条回升到几条。
档案馆首页不是一张空列表，而是**全局闭环进度 + 每份档案的唯一下一步**。

---

## 界面速览

<p align="center">
  <img src="docs/screenshots/01-hall.png" alt="档案馆 · 求职作战室" width="88%">
</p>
<p align="center"><sub>档案馆 · 求职作战室：闭环进度、四段防线、补课学时与唯一下一步</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/02-workshop.png" alt="简历工坊"><br><sub>简历工坊：一寸照上传、自定义纸张与模块，真 PDF 预览与下载</sub></td>
<td width="50%"><img src="docs/screenshots/03-grill.png" alt="简历拷打室"><br><sub>简历拷打室：逐条击穿明细与一键采纳</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/04-interview.png" alt="模拟面试"><br><sub>模拟面试：岗位自动识别，五环节加权抽题</sub></td>
<td width="50%"><img src="docs/screenshots/05-growth.png" alt="成长档案"><br><sub>成长档案：自评 vs 实测能力图谱 + 补课清单</sub></td>
</tr>
</table>

<p align="center">
  <img src="docs/screenshots/06-radar.png" alt="实习雷达" width="88%">
</p>
<p align="center"><sub>实习雷达：JD 抓取池 / 粘贴导入，双匹配分与投递看板</sub></p>

<p align="center">
  <img src="docs/screenshots/07-pdf-preview.png" alt="PDF 预览" width="88%">
</p>
<p align="center"><sub>PDF 预览：内置逐页渲染，不依赖浏览器 PDF 插件，点开即看真实分页效果</sub></p>

<p align="center">
  <img src="docs/screenshots/08-modules.png" alt="模块管理" width="62%">
</p>
<p align="center"><sub>模块管理：内置模块一键显隐，荣誉 / 证书 / 校园经历 / 作品集预设一键添加，也可自定义</sub></p>

---

## 核心特性

### 简历拷打室（旗舰）

- **三 Agent 状态机**：面试官负责追问、评估员判定防线、报告员结案。手写状态机 + tool-calling 循环，
  不上重框架，每一行都能在答辩里讲清。
- **逐条审讯**：技能与项目条目逐个过，按「稳固 / 危险 / 击穿 / 未问到」四段计防线；
  未追问到的条目**不计入防线**，不虚报。
- **内心 OS 与防线值**：前端看到戏剧化的面试官心理活动，考点清单与怀疑度只存服务端，防止背题。
- **三档难度**：HR 初筛（广而浅）/ 技术面（深挖细节）/ 压力面（质疑一切，要量化证据）。
- **结案即行动**：每条击穿给到考点级明细、建议降级或删除，一键回写简历；补课清单来自精选库，
  带真实学时与链接。

### 零幻觉资源

补课资源只从精选库出，优先 B 站中文精品视频课（**146 门，BV 号逐个经 `api.bilibili.com` 校验**，
标题 / UP 主 / 集数 / 学时取自接口真实返回），其次英文经典课程与官方文档，最后才给搜索关键词。
**库外缺口只给关键词，绝不编造链接。**

### 其余模块

| 模块 | 能做什么 |
|------|----------|
| 简历工坊 | 支持 **PDF / Word (`.docx`) / 图片简历（多模态视觉 OCR）/ Markdown / JSON** 导入及档案馆上传一键建档；一寸照自动裁切、自定义纸张与模板、纸面防线徽章、单页篇幅体检、图片 PDF / 矢量 ATS PDF 双导出与版本对比回滚 |
| 简历拷打室 | 三 Agent 逐条审讯，支持按目标 JD 加权与首页试拷打虚拟定向考点，语音朗读开关，移动端防线抽屉 |
| 拷打报告 | 击穿明细 → 真实补课资源 → 单条或批量一键安全降级回写 → 再拷打验证 |
| 实习雷达 | 9 个公开源实时抓取（腾讯 / 阿里 / 网易 / 实习僧 / **V2EX 酷工作** + 海外 4 源）、后台定时巡检、单条公开 URL 抓取、网页采集小书签、按简历匹配度排序、双匹配分与投递看板 |
| 面试台账 | 一家公司一行，支持**通知文本/`.eml` 智能解析**、**邮箱 IMAP 只读同步**与**网页采集小书签**三通道增量入账，筛选/排序/撤销与 CSV 导出 |
| 模拟面试 | 五阶段（自我介绍 / 项目深挖 / 技术基础 / 场景题 / 反问），按 JD 加权抽题、弱轮一键记入复盘或拷打单练 |
| 作品集顾问 | 按实测缺口或目标 JD 推荐补洞项目，附验收口径与教程，支持**一键带入简历项目草稿** |
| 成长档案 | 能力图谱双条（自评 vs 实测）+ 补课进度条 + **零幻觉自动找课（B 站 `view` 验真 + GitHub 实战库）** + B 站公开收藏夹/合集整套拉取 |
| 面试复盘 | 录入真实面试被问倒的题 → 自动匹配精选库补课；库外缺口一键跳转自动找课验真 |
| 文案生成 | 基于档案 + JD 一键生成**自我介绍 / 求职信 / Boss直聘冷启动打招呼语**，支持在线微调、字数统计与 `.txt` 导出 |

全局还有 `/hall` 档案馆（作战室）、`/guide` 使用指南、`/settings` 设置与 `/about` 原创声明。

---

## 快速开始

### 环境要求

- Python **3.11+**
- Node.js **18+**（本项目在 Node 24 上开发）
- Windows / macOS / Linux

### 一键启动（推荐）

```bash
# Windows：双击 start.bat
# macOS / Linux：
bash start.sh
```

脚本会自动创建虚拟环境、安装依赖、复制 `.env.example`、启动后端（:8000）与前端（:5173），
并预置演示档案。完成后打开 **http://localhost:5173**。

### 手动启动

```bash
# 后端
cd backend
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt      # Windows
# source .venv/bin/activate && pip install -r requirements.txt  # macOS / Linux
cp app/.env.example app/.env                                  # 可选：填真实模型 Key
.venv/Scripts/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 另开终端：后端就绪后预置演示数据
.venv/Scripts/python scripts/seed_demo.py

# 前端
cd frontend && npm install && npm run dev
```

### 接入真实模型（可选）

本地完整版支持**两种方式**（无需重启推荐方式 1）：

1. **网页可视化热配置（推荐）**：打开顶部「设置 → 模型服务」，直接选择百炼 / DeepSeek / Moonshot Kimi / 智谱 GLM / SiliconFlow / OpenAI / **Ollama 本地模型（免 Key）**，拉取模型、一键测活并保存即生效；密钥仅存本机 SQLite 且脱敏不随备份导出。
2. **环境变量 `.env`**：编辑 `backend/app/.env` 写入 `DASHSCOPE_API_KEY=你的百炼Key` 后重启后端。**`.env` 已被 `.gitignore` 排除，不会进入仓库。**

不填 Key 时自动进入确定性 mock 模式，无需联网即可走完整闭环，适合现场演示与兜底。

---

## 在线演示版

在线版把后端逻辑（拷打 / 面试状态机、mock 引擎、闭环规则）完整移植为浏览器内 TypeScript
（`frontend/src/webdemo/`），首次加载从 `public/webdemo/seed.json` 注入示例档案，全部模块可玩。

| | 本地完整版 | 在线演示版 |
|---|---|---|
| 构建命令 | `npm run dev` | `npm run build`（`.env.production` 置 `VITE_WEB_DEMO=1`） |
| 数据存储 | 本地 SQLite（`backend/app/data/offerlab.db`） | 访客浏览器 localStorage，可导出 JSON 带走 |
| AI 引擎 | 可接 Qwen（Key 存 `.env`） | 默认离线 mock；设置页可启用浏览器直连真实模型（流式） |
| JD 池 | 实时抓取 + 粘贴导入 | 抓取快照（2026-11-17，316 条）+ 粘贴导入 |
| 防背题 | 考点 / 怀疑度只存服务端 | 考点在浏览器内存（演示取舍，页面上已明示） |

在线版设置页支持百炼 / DeepSeek / Moonshot / 智谱 / SiliconFlow / OpenAI / 自定义服务商，
可一键拉取可用模型并测试流式连接；密钥与全部数据只存访客浏览器，不经过任何中间服务器。
调用失败会明确提示并回退离线引擎。

---

## 项目结构

```
天池大赛/
├─ start.bat / start.sh            一键启动（建环境、装依赖、拉起前后端、预置演示数据）
├─ examples/sample_resume.json     示例简历（JSON Resume 扩展：技能 / 经历 / 项目 / 量化描述 / GPA / 荣誉）
├─ docs/
│  ├─ 项目规划书.md                 需求与排期
│  ├─ 项目文档.md                   架构、创新点、技术选型与使用说明
│  ├─ 演示视频分镜.md               3 分钟演示脚本与兜底
│  ├─ screenshots/                  README 界面截图（取自在线演示版）
│  └─ forum/                        参赛作品帖与发布清单
├─ backend/
│  ├─ app/
│  │  ├─ main.py / db.py / models.py
│  │  ├─ core/config.py             配置（.env）
│  │  ├─ llm/                       百炼客户端 + 考点 / JD 提取
│  │  ├─ grill/                     三 Agent 状态机 + 缺口与资源匹配
│  │  ├─ interview/                 五阶段面试引擎
│  │  ├─ api/                       REST + SSE 路由
│  │  ├─ schemas/                   Pydantic v2 模型
│  │  └─ data/                      resources.json（271 条）/ question_bank.json / portfolio_projects.json
│  ├─ scripts/seed_demo.py          预置演示档案
│  ├─ scripts/seed_loop_demo.py     真实跑完「拷打 → 降级 → 补课 → 复测」闭环并留档
│  ├─ tools/ingest_bilibili.py      B 站课程入库（逐个校验 BV 号，失败即丢弃）
│  └─ tests/                        验收脚本（需后端运行，见下方「验收」）
└─ frontend/                        Vite + React 18 + TypeScript + Tailwind CSS v4 + Zustand
   ├─ public/webdemo/seed.json      在线演示版种子数据（由本地 SQLite 全表导出）
   └─ src/
      ├─ components/                ProfileCard / LoopStrip / ProfileSwitcher / Overlays
      ├─ pages/                     首页（电影级动效） + 九个模块页面 + 档案馆 / 使用指南 / 设置 / 原创声明
      ├─ webdemo/                   浏览器内引擎（状态机、mock、存储与种子注入）
      └─ store/                     全局状态、统一 toast 与 promise 式确认
```

---

## 工程与设计取舍

- **不引入 Agent 框架**：状态机与 tool-calling 循环手写在 `backend/app/grill/`，
  流程可审计、可测试，答辩时能逐行解释。
- **SSE 流式**：拷打与模拟面试用 `sse-starlette` 推送增量内容，首 token 延迟可感知地更低。
- **一份引擎两种运行时**：后端逻辑移植为浏览器 TypeScript（`frontend/src/webdemo/`），
  在线演示无需服务器也能完整运行；差异在页面上诚实标注。
- **防背题**：考点清单与怀疑度只存服务端，前端仅展示戏剧化的内心 OS 摘要。
- **统一交互**：全站无浏览器原生弹窗，销毁走应用内确认浮层，删除类操作带 7 秒撤销。
- **响应式**：导航在移动端为两行胶囊，防线面板可折叠为抽屉。

---

## 诚实呈现与数据边界

这是作者主动设定的产品约束，也写进了站内 `/about` 原创声明：

- **演示档案均为虚构示例**（含「张三」等），姓名、院校、公司、投递记录不对应任何真实个人。
- **零幻觉资源**：库外缺口只给搜索关键词，不编造链接；B 站课程只引用公开页面与接口返回的元信息。
- **JD 来源如实标注**：公开页面抓取快照或用户手动粘贴导入，受限来源标注原因；快照页面明示抓取时间。
- **mock 明示**：未配置真实模型时，页面与设置页均标注当前为离线 mock 引擎。
- **全站访问计数**：页脚「全站累计访问」由第三方公共计数器
  `abacus.jasoncameron.dev` 提供，仅记录页面打开次数、不含访客身份；本机曲线只存浏览器 localStorage。
- **开发说明**：开发过程使用了 AI 编程助手辅助编码、调试与文案润色，最终内容由作者审校并对真实性负责。

---

## 隐私与安全

- **无登录、无账号**：本地版数据存本机 SQLite；在线版存访客浏览器 localStorage。
- **简历可带走**：一键导出 JSON，不上传第三方。
- **Key 仅本地**：本地版存 `backend/app/.env`；在线版存浏览器 localStorage，直连服务商。
- **仓库不含密钥与运行数据**：`.env`、`*.db`、`.venv`、`node_modules`、`dist` 均已忽略。

---

## 技术栈

| 层 | 选型 |
|---|---|
| 前端 | Vite 6 · React 18 · TypeScript · Tailwind CSS v4 · Zustand · React Router |
| 后端 | Python 3.11+ · FastAPI · SQLAlchemy 2.0 async · Pydantic v2 · sse-starlette |
| 模型 | 阿里云百炼 Qwen（OpenAI 兼容）；浏览器演示版可直连多家服务商 |
| 存储 | SQLite（aiosqlite）；在线演示版为 localStorage |

更多架构与选型理由见 [docs/项目文档.md](docs/项目文档.md)。

---

## 验收

后端启动后，`backend/tests/` 下是与业务一一对应的验收脚本（直接断言真实 HTTP 接口，非 mock）：

```bash
cd backend
.venv/Scripts/python tests/test_d1_acceptance.py <profile_id>   # 导入 → 编辑 → 导出 → 版本回滚
.venv/Scripts/python tests/test_grill_engine.py                 # 拷打状态机与击穿判定
.venv/Scripts/python tests/test_grill_sse.py                    # SSE 流式接口
.venv/Scripts/python tests/test_loop_close.py                   # 闭环：降级 → 补课 → 复测 → 回升
.venv/Scripts/python tests/test_p2.py                            # P2 模块验收
```

前端质量门禁：

```bash
cd frontend
npm run build        # tsc 严格模式 + 生产构建
```

---

## 路线图

- [x] 三 Agent 拷打闭环（击穿 → 补课 → 回写 → 复测）
- [x] 零幻觉精选资源库（271 条，146 门 B 站课程逐个校验）+ 按缺口实时搜课验真与合集抓取
- [x] 在线演示版（浏览器内完整引擎 + 双端全量 JSON 备份互通）
- [x] 多模态简历解析（PDF / Word `.docx` / 图片视觉识别 / Markdown / JSON 一键建档与导入）
- [x] 投递追踪自动化（通知文本/`.eml` 智能解析 + 邮箱 IMAP 只读同步 + 网页采集小书签）
- [x] 自动 JD 抓取升级（定时巡检 + V2EX 公开源 + 单条 URL 抓取 + 简历匹配度排序）
- [x] 本地完整版网页热切换模型服务（支持百炼 / DeepSeek / Kimi / GLM / Ollama）

---

## 版权与使用

本项目为个人原创参赛作品，**保留所有权利**。未经作者书面许可，不得复制、转载、镜像或商业使用
本作品及 Logo；大赛评审、展示与学习交流除外。站内 AI 建议仅作求职准备参考，不构成任何录用或薪资承诺。

以「张三」为代表的全部演示数据均为虚构，如有雷同纯属巧合。如对内容有疑问，可通过大赛组委会联系作者。
