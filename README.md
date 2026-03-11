# 德州扑克游戏 (Texas Hold'em Poker)

一个基于 Node.js + Socket.IO 的多人在线德州扑克游戏，支持最多 12 人同时游戏。

## 项目结构

```
poker-game/
├── server.js              # 主服务器文件（游戏逻辑 + WebSocket）
├── package.json           # 项目依赖配置
├── public/                # 前端静态文件
│   ├── index.html         # 游戏主页面
│   ├── css/
│   │   └── style.css      # 样式文件
│   └── js/
│       ├── game.js        # 前端游戏逻辑
│       └── poker.js       # 扑克牌工具函数
├── tests/                 # 测试文件
│   ├── game.test.js       # 游戏逻辑测试
│   ├── poker.test.js      # 扑克牌测试
│   └── room.test.js       # 房间功能测试
└── TEST_REPORT.md         # 测试报告
```

## 技术栈

- **后端**: Node.js + Express + Socket.IO
- **前端**: 原生 HTML5 + CSS3 + JavaScript
- **通信**: WebSocket (Socket.IO)
- **测试**: Jest

## 功能特性

- 创建/加入房间
- 支持玩家和观众两种角色
- 自动开始游戏（2人即开）
- 完整的德州扑克规则
  - 翻牌前 (Pre-flop)
  - 翻牌 (Flop)
  - 转牌 (Turn)
  - 河牌 (River)
  - 摊牌 (Showdown)
- 牌型自动判定
  - 同花顺、四条、葫芦、同花、顺子、三条、两对、一对、高牌
- 实时聊天功能
- 观众排队机制
- 响应式设计，支持移动端

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 启动服务器

```bash
# 开发模式（自动重启）
npm run dev

# 生产模式
npm start
```

### 3. 访问游戏

打开浏览器访问: `http://localhost:3000`

## 游戏流程

1. 输入昵称和房间号
2. 选择身份（玩家/观众）
3. 创建或加入房间
4. 等待至少 2 名玩家，游戏自动开始
5. 按照德州扑克规则进行游戏

## 操作说明

| 操作 | 说明 |
|------|------|
| 弃牌 (Fold) | 放弃当前手牌 |
| 过牌 (Check) | 不下注，轮到下一位 |
| 跟注 (Call) | 跟随当前最高下注 |
| 加注 (Raise) | 提高下注金额 |
| 全押 (All-in) | 押上所有筹码 |

## 牌型大小（从大到小）

1. 同花顺 (Straight Flush)
2. 四条 (Four of a Kind)
3. 葫芦 (Full House)
4. 同花 (Flush)
5. 顺子 (Straight)
6. 三条 (Three of a Kind)
7. 两对 (Two Pair)
8. 一对 (One Pair)
9. 高牌 (High Card)

## 环境变量

| 变量名 | 说明 | 默认值 |
|--------|------|--------|
| PORT | 服务器端口 | 3000 |

## 测试

```bash
# 运行测试
npm test
```

## 项目状态

- 测试通过率: 90.9% (10/11)
- 核心功能已完成
- 支持多房间并发

## 许可证

MIT
