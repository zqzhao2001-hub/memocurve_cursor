# MemoCurve — 智能记忆助手

融合 6 种记忆科学框架，专为 iOS 设计的自适应间隔重复系统。

## 快速启动

### 1. 后端（FastAPI）

```bash
cd backend
cp .env.example .env          # 填入 OPENAI_API_KEY（可选）
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

API 交互文档：http://localhost:8000/docs

### 2. 前端（Expo · iOS）

```bash
cd frontend
cp .env.example .env
npm install
npx expo start --ios          # iOS 模拟器
# 真机调试：修改 .env 中的 API_URL 为局域网 IP
```

### 3. 生成 App 图标（需要 ImageMagick）

```bash
brew install imagemagick
bash frontend/scripts/generate-assets.sh
```

### 4. EAS 打包上架

```bash
npm install -g eas-cli
eas login
eas build --platform ios --profile preview   # 内测包
eas build --platform ios --profile production # 正式包
eas submit --platform ios                    # 提交 App Store
```

---

## 项目结构

```
.
├── frontend/                  # Expo React Native (iOS)
│   ├── app/
│   │   ├── (tabs)/            # 底部 Tab
│   │   │   ├── index.tsx      # 首页 Dashboard
│   │   │   ├── library.tsx    # 资料库
│   │   │   ├── study.tsx      # 学习中心
│   │   │   └── progress.tsx   # 进度统计
│   │   ├── deck/[id].tsx      # 学习本详情
│   │   ├── card/
│   │   │   ├── new.tsx        # 新建卡片（+ AI 生成）
│   │   │   └── [id]/edit.tsx  # 编辑卡片
│   │   ├── session.tsx        # 学习会话（翻卡 + 评分）
│   │   ├── upload.tsx         # 文件上传解析
│   │   └── settings.tsx       # 设置（通知/等级/API）
│   ├── components/
│   │   ├── FlashCard.tsx      # 3D翻转 + 手势滑动评分
│   │   ├── DeckCard.tsx       # 学习本卡片
│   │   ├── ProgressRing.tsx   # SVG 环形进度
│   │   └── ui/                # LevelBadge, ThemedText, ThemedView
│   ├── hooks/
│   │   ├── useMemoryModel.ts  # MemoCore™ 算法 Hook
│   │   └── useThemeColor.ts   # 深色/浅色主题
│   ├── services/
│   │   ├── api.ts             # 类型安全 API 客户端
│   │   └── notifications.ts   # 每日提醒 + 徽章管理
│   ├── store/useStore.ts      # Zustand 全局状态
│   ├── constants/
│   │   ├── Colors.ts          # iOS 17 系统色板
│   │   └── MemoryModel.ts     # 算法常量 + 三级配置
│   ├── types/index.ts         # 全局 TypeScript 类型
│   ├── scripts/generate-assets.sh
│   ├── eas.json               # EAS Build 配置
│   └── app.json               # Expo 配置
│
└── backend/                   # FastAPI Python
    ├── main.py                # 服务入口
    ├── models/
    │   ├── database.py        # SQLAlchemy ORM (6张表)
    │   ├── memory_algorithm.py # MemoCore™ 核心算法
    │   └── schemas.py         # Pydantic 请求/响应模型
    ├── routers/
    │   ├── decks.py           # 学习本 CRUD
    │   ├── cards.py           # 卡片 CRUD + 复习
    │   ├── upload.py          # 文件上传 + SQ3R 解析
    │   ├── study.py           # 学习会话 + 统计聚合
    │   └── ai.py              # AI 题目生成（OpenAI）
    ├── services/
    │   └── file_parser.py     # PDF / DOCX / TXT / OCR
    └── requirements.txt
```

---

## 记忆模型（MemoCore™）

### 6 大框架

| 框架 | 公式/原理 | 作用 |
|------|-----------|------|
| Ebbinghaus 遗忘曲线 | R(t) = e^(-t/S) | 决定「何时」复习 |
| SRS SM-2 | I(n+1) = I(n) × EF | 动态计算「间隔多久」 |
| Active Recall | 主动提取 > 被动重读 | 强制深度「如何」复习 |
| Interleaving 交错 | 混合主题 > 集中练习 | 编排「复习顺序」 |
| SQ3R | 概览→提问→阅读→复述→复习 | 将上传内容转化为卡片 |
| DCT 双重编码 | 视觉 + 语言双通道 | 增强记忆编码强度 |

### 三级难度对照

| | 初级 Simple | 中级 Medium | 高级 Advanced |
|---|---|---|---|
| 复习间隔 | 1→3→7→14→30 天 | 1→2→5→10→21 天 | 1→2→4→8→16 天 |
| 题目格式 | 选择/判断 | 完形填空 | 费曼技巧 |
| 交错主题 | 2 个 | 4 个 | 5+ 个 |
| 双重编码 | 可选 | 必须 | 必须 |
| 单次时长 | 15 分钟 | 25 分钟 | 40 分钟 |

### AI 辅助生成

- 配置 `OPENAI_API_KEY` 后，新建卡片时点击「AI 生成」自动生成答案
- 未配置时自动降级为基于 SQ3R 的规则生成
- 支持 qa / cloze / feynman 三种卡片格式

### 支持的文件格式

| 格式 | 解析库 |
|------|--------|
| PDF | PyMuPDF |
| Word (.docx) | python-docx |
| 纯文本 | 自动检测编码 |
| 图片 | pytesseract + Tesseract OCR |

---

## API 端点速查

```
GET  /                      # 服务信息
GET  /health                # 健康检查
GET  /docs                  # Swagger UI

GET  /decks                 # 学习本列表
POST /decks                 # 创建学习本
GET  /decks/{id}            # 学习本详情
DELETE /decks/{id}          # 删除学习本

GET  /cards/due             # 待复习卡片（已交错）
POST /cards                 # 创建卡片
POST /cards/{id}/review     # 提交复习评分

POST /upload                # 上传文件
GET  /upload/status/{id}    # 查询解析进度

POST /study/start           # 开始学习会话
POST /study/{id}/complete   # 完成学习会话
GET  /study/stats           # 学习统计

POST /ai/generate-back      # AI 生成卡片背面
POST /ai/generate-cards     # AI 从文本批量生成卡片
GET  /ai/health             # AI 服务状态
```
