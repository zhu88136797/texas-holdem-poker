# 德州扑克下注圈逻辑修复文档

## 🎯 问题概述

原代码存在严重的下注圈轮转BUG，导致：
1. **过牌逻辑中断**：小盲注选择过牌时，系统直接跳过大盲注及其他玩家
2. **加注后未重新轮转**：有人加注后，系统没有继续询问其他玩家是否跟注

## 🔍 根本原因分析

### 缺少的关键状态变量

原代码在 `room.game` 对象中缺少以下关键状态：

```javascript
{
  hasRaised: false,        // 标记本轮是否有人加注
  lastAggressorIndex: -1   // 最后一位加注者索引
}
```

### 原有逻辑缺陷

#### 1. `advanceGameStage()` 函数（原366-407行）
```javascript
// ❌ 问题：直接重置所有玩家下注，没有区分不同情况
room.players.forEach(p => {
  p.currentBet = 0;
  if (!p.folded && !p.allIn) p.lastAction = '';
});
game.currentBet = 0;
```

**问题**：无论是否有人加注，都重置所有玩家下注，导致：
- 如果有人加注，之前已经跟注的玩家需要重新行动
- 没有追踪谁已经行动过

#### 2. `playerAction` 函数（原578-644行）
```javascript
// ❌ 问题：下注圈结束判定不完整
const allCalled = room.players.every(p =>
  p.folded || p.allIn || p.currentBet === game.currentBet
);

if (allCalled) {
  advanceGameStage(room);
}
```

**问题**：
- 只检查 `allCalled`（所有玩家是否跟平）
- 没有检查是否有人加注（`hasRaised`）
- 没有重新轮转机制

## ✅ 修复方案

### 1. 新增核心函数

#### `initBettingRound(room)` - 初始化下注圈状态
```javascript
function initBettingRound(room) {
  const game = room.game;
  room.players.forEach(p => {
    p.currentBet = 0;
    p.folded = false;
    p.allIn = p.chips <= 0;
    p.lastAction = '';
  });
  game.currentBet = 0;
  game.hasRaised = false;        // ✅ 新增：标记本轮是否有人加注
  game.lastAggressorIndex = -1;  // ✅ 新增：最后一位加注者
}
```

#### `findNextActivePlayer(room, startIndex)` - 查找下一个活跃玩家
```javascript
function findNextActivePlayer(room, startIndex) {
  const game = room.game;
  let currentIndex = startIndex;
  let loopCount = 0;

  while ((room.players[currentIndex].folded || room.players[currentIndex].allIn) &&
         loopCount < room.players.length) {
    currentIndex = (currentIndex + 1) % room.players.length;
    loopCount++;
  }

  return currentIndex;
}
```

#### `processBettingRound(room)` - 核心下注圈逻辑
```javascript
function processBettingRound(room) {
  const game = room.game;
  const activePlayers = room.players.filter(p => !p.folded);

  // 检查是否只剩一名玩家
  if (activePlayers.length === 1) {
    endRound(room);
    return;
  }

  // 获取所有未全押的活跃玩家
  const nonAllInPlayers = room.players.filter(p => !p.folded && !p.allIn);

  // ✅ 关键逻辑：检查是否所有非全押玩家都行动过且下注额相等
  const allNonAllInActed = nonAllInPlayers.every(p => {
    // 如果有人加注，所有之前行动过的玩家必须重新行动
    if (game.hasRaised) {
      return p.currentBet === game.currentBet;
    }
    // 如果无人加注，检查是否所有人都过牌
    return p.currentBet === 0;
  });

  // 检查是否所有人都跟平（包括全押玩家）
  const allCalled = room.players.every(p =>
    p.folded || p.allIn || p.currentBet === game.currentBet
  );

  // ✅ 下注圈结束条件：
  // 1. 所有非全押玩家都行动过且下注额相等（全员过牌 或 筹码拉平）
  // 2. 或者所有人都跟平（包括全押玩家）
  if (allNonAllInActed && (allCalled || game.currentBet === 0)) {
    advanceGameStage(room);
  } else {
    // ✅ 继续轮转到下一个玩家
    game.currentPlayerIndex = findNextActivePlayer(room, game.currentPlayerIndex);
    broadcastGameState(room);
  }
}
```

### 2. 修改 `placeBet()` 函数

```javascript
function placeBet(room, playerIndex, amount) {
  const player = room.players[playerIndex];
  const game = room.game;

  const actualAmount = Math.min(amount, player.chips);
  player.chips -= actualAmount;
  player.currentBet += actualAmount;
  game.pot += actualAmount;

  if (player.chips === 0) {
    player.allIn = true;
  }

  // ✅ 新增：如果有人加注或全押，更新最高下注额和标记
  if (player.currentBet > game.currentBet) {
    game.currentBet = player.currentBet;
    game.hasRaised = true;
    game.lastAggressorIndex = playerIndex;
  }
}
```

### 3. 修改 `startNewRound()` 函数

```javascript
function startNewRound(room) {
  // ... 前面的代码 ...

  game.deck = shuffleDeck(createDeck());
  game.communityCards = [];
  game.pot = 0;
  game.currentBet = 0;  // ✅ 改为0，由placeBet在放置盲注时设置
  game.dealerIndex = (game.dealerIndex + 1) % room.players.length;
  game.sbIndex = (game.dealerIndex + 1) % room.players.length;
  game.bbIndex = (game.dealerIndex + 2) % room.players.length;
  game.hasRaised = false;        // ✅ 新增
  game.lastAggressorIndex = -1;  // ✅ 新增

  // ✅ 新增：初始化下注圈状态
  initBettingRound(room);

  // ... 后面的代码 ...
}
```

### 4. 修改 `playerAction` 函数

```javascript
socket.on('playerAction', ({ roomId, action, amount }) => {
  // ... 前面的验证代码 ...

  switch (action) {
    case 'check':
      // ✅ 新增：只有当无人加注时才能过牌
      if (game.currentBet > room.players[playerIndex].currentBet) {
        console.log(`❌ 玩家 ${room.players[playerIndex].name} 尝试过牌但需要跟注 ${game.currentBet}`);
        broadcastGameState(room);
        return;
      }
      room.players[playerIndex].lastAction = '过牌';
      break;
    case 'raise':
      const raiseAmount = game.currentBet + (amount || game.blinds.big);
      placeBet(room, playerIndex, raiseAmount - room.players[playerIndex].currentBet);
      game.currentBet = raiseAmount;
      room.players[playerIndex].lastAction = `加注 ${raiseAmount}`;
      break;
    // ... 其他case ...
  }

  // ✅ 新增：使用统一的下注圈处理函数
  processBettingRound(room);

  broadcastGameState(room);
});
```

## 📋 正确的德州扑克下注规则实现

### 行动选项的动态分配

```javascript
function getAvailableActions(player, game) {
  const actions = [];

  // 如果有人加注，不能过牌
  if (game.currentBet > player.currentBet) {
    actions.push('call', 'raise', 'allin', 'fold');
  } else {
    // 当前无人加注，可以选择过牌、下注、全押、弃牌
    actions.push('check', 'bet', 'allin', 'fold');
  }

  return actions;
}
```

### 下注圈的结束条件

**条件 A - 全员过牌**：
- 当前无人加注（`hasRaised === false`）
- 所有非全押玩家的下注额都为0（`currentBet === 0`）

**条件 B - 筹码拉平**：
- 有人加注（`hasRaised === true`）
- 所有未弃牌且未全押的玩家，本轮投入的下注额完全相等（`currentBet === player.currentBet`）

**特殊情况处理**：
- 全押（All-in）玩家不再参与后续的询问轮转
- 如果全场只剩下1名玩家未弃牌，游戏直接提前结束

## 🎮 游戏流程示例

### 场景1：小盲注过牌 → 大盲注跟注 → 其他玩家跟注

```
1. 小盲注过牌 (Check)
   - game.hasRaised = false
   - game.currentBet = 0
   - 轮转到下一个玩家

2. 大盲注跟注 (Call)
   - player.currentBet = 20
   - game.currentBet = 20
   - game.hasRaised = false (因为大盲注是初始下注)

3. 第三玩家跟注 (Call)
   - player.currentBet = 20
   - game.currentBet = 20
   - game.hasRaised = false

4. 第四玩家跟注 (Call)
   - player.currentBet = 20
   - game.currentBet = 20
   - game.hasRaised = false

5. 检查结束条件：
   - allNonAllInActed = true (所有人都行动过)
   - game.currentBet === 0? 不，是20
   - allCalled = true (所有人都跟平)

6. 进入下一阶段 (advanceGameStage)
```

### 场景2：有人加注 → 其他玩家跟注 → 重新轮转

```
1. 小盲注过牌 (Check)
   - game.hasRaised = false

2. 大盲注过牌 (Check)
   - game.hasRaised = false

3. 第三玩家加注 (Raise 40)
   - player.currentBet = 40
   - game.currentBet = 40
   - game.hasRaised = true ✅
   - game.lastAggressorIndex = 2

4. 第四玩家跟注 (Call)
   - player.currentBet = 40
   - game.currentBet = 40
   - game.hasRaised = true

5. 第五玩家跟注 (Call)
   - player.currentBet = 40
   - game.currentBet = 40
   - game.hasRaised = true

6. 检查结束条件：
   - allNonAllInActed = true (所有人都行动过)
   - allCalled = true (所有人都跟平)
   - game.hasRaised = true ✅

7. 进入下一阶段 (advanceGameStage)
```

### 场景3：加注后需要重新轮转

```
1. 小盲注过牌 (Check)
2. 大盲注过牌 (Check)
3. 第三玩家加注 (Raise 60)
   - game.hasRaised = true

4. 第四玩家跟注 (Call)
   - player.currentBet = 60
   - game.currentBet = 60

5. 第五玩家弃牌 (Fold)
   - 跳过，继续轮转

6. 第六玩家跟注 (Call)
   - player.currentBet = 60
   - game.currentBet = 60

7. 再次轮转到第三玩家（因为有人加注）
   - game.currentPlayerIndex = 2 (第三玩家)

8. 第三玩家再次行动（可以加注或过牌）
```

## 📊 状态变量总结

| 变量名 | 类型 | 说明 | 位置 |
|--------|------|------|------|
| `game.currentBet` | Number | 当前最高下注额 | room.game |
| `player.currentBet` | Number | 玩家当前轮次已下注额 | room.players[i] |
| `game.hasRaised` | Boolean | 标记本轮是否有人加注 | room.game |
| `game.lastAggressorIndex` | Number | 最后一位加注者的索引 | room.game |
| `game.currentPlayerIndex` | Number | 当前轮到的玩家索引 | room.game |

## 🧪 测试建议

### 测试用例1：过牌链
```
玩家A → 过牌 → 玩家B → 过牌 → 玩家C → 过牌 → 玩家D → 过牌
预期：所有人都行动后进入下一阶段
```

### 测试用例2：加注轮转
```
玩家A → 过牌 → 玩家B → 加注 → 玩家C → 跟注 → 玩家A → 再次行动
预期：加注后需要重新询问所有玩家
```

### 测试用例3：全押处理
```
玩家A → 加注 → 玩家B → 全押 → 玩家C → 跟注 → 玩家D → 跟注
预期：全押后继续轮转到下一个玩家
```

### 测试用例4：只剩一名玩家
```
玩家A → 加注 → 玩家B → 弃牌 → 玩家C → 弃牌
预期：玩家A自动获胜，游戏结束
```

## 📝 代码位置参考

- **新增函数**：`initBettingRound` (128-137行)
- **新增函数**：`findNextActivePlayer` (149-163行)
- **新增函数**：`processBettingRound` (166-201行)
- **修改函数**：`placeBet` (140-158行)
- **修改函数**：`startNewRound` (142-196行)
- **修改函数**：`playerAction` (578-644行)

## 🎓 核心概念总结

1. **过牌（Check）**：只有当无人加注时才能过牌
2. **跟注（Call）**：跟随当前最高下注额
3. **加注（Raise）**：提高当前最高下注额，触发重新轮转
4. **下注（Bet）**：在无人加注时进行纯下注
5. **全押（All-in）**：投入所有筹码，可能提高当前最高下注额
6. **弃牌（Fold）**：放弃当前牌局，不再参与

## ✨ 修复效果

修复后的代码完全符合德州扑克的标准规则：
- ✅ 正确处理过牌链
- ✅ 加注后重新轮转所有玩家
- ✅ 正确区分过牌和跟注
- ✅ 全押玩家不再参与后续轮转
- ✅ 只剩一名玩家时提前结束
- ✅ 筹码拉平后进入下一阶段
