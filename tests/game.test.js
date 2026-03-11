// 游戏流程测试

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

// 模拟游戏状态
const rooms = new Map();
const players = new Map();

// 扑克牌工具
function createDeck() {
  const deck = [];
  for (let suit of SUITS) {
    for (let rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

function shuffleDeck(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function getCombinations(arr, k) {
  if (k === 1) return arr.map(x => [x]);
  const combs = [];
  for (let i = 0; i < arr.length - k + 1; i++) {
    const head = arr[i];
    const tail = arr.slice(i + 1);
    const tailCombs = getCombinations(tail, k - 1);
    tailCombs.forEach(tc => combs.push([head, ...tc]));
  }
  return combs;
}

function evaluateFiveCards(cards) {
  const values = cards.map(c => RANKS.indexOf(c.rank)).sort((a, b) => b - a);
  const suits = cards.map(c => c.suit);
  
  const rankCount = {};
  values.forEach(v => rankCount[v] = (rankCount[v] || 0) + 1);
  const counts = Object.values(rankCount).sort((a, b) => b - a);
  
  const isFlush = suits.every(s => s === suits[0]);
  const isStraight = values[0] - values[4] === 4 || 
    (values[0] === 12 && values[1] === 3 && values[2] === 2 && values[3] === 1 && values[4] === 0);
  
  if (isFlush && isStraight) return { rank: 8, name: '同花顺', value: 800 + values[0] };
  if (counts[0] === 4) return { rank: 7, name: '四条', value: 700 + values[0] };
  if (counts[0] === 3 && counts[1] === 2) return { rank: 6, name: '葫芦', value: 600 + values[0] };
  if (isFlush) return { rank: 5, name: '同花', value: 500 + values[0] };
  if (isStraight) return { rank: 4, name: '顺子', value: 400 + values[0] };
  if (counts[0] === 3) return { rank: 3, name: '三条', value: 300 + values[0] };
  if (counts[0] === 2 && counts[1] === 2) return { rank: 2, name: '两对', value: 200 + values[0] };
  if (counts[0] === 2) return { rank: 1, name: '一对', value: 100 + values[0] };
  return { rank: 0, name: '高牌', value: values[0] };
}

function evaluateHand(holeCards, communityCards) {
  const allCards = [...holeCards, ...communityCards];
  if (allCards.length < 5) return { rank: 0, name: 'High Card', value: 0 };
  
  const combinations = getCombinations(allCards, 5);
  let bestHand = { rank: -1, value: 0 };
  
  for (const combo of combinations) {
    const hand = evaluateFiveCards(combo);
    if (hand.value > bestHand.value) {
      bestHand = hand;
    }
  }
  
  return bestHand;
}

// 房间管理
function getOrCreateRoom(roomId, hostId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      hostId,
      maxPlayers: 12,
      players: [],
      spectators: [],
      game: {
        status: 'waiting',
        round: 0,
        deck: [],
        communityCards: [],
        pot: 0,
        currentBet: 0,
        dealerIndex: 0,
        currentPlayerIndex: 0,
        blinds: { small: 10, big: 20 },
        sbIndex: 0,
        bbIndex: 0,
        started: false
      }
    });
  }
  return rooms.get(roomId);
}

function addPlayer(room, playerId, playerName) {
  const player = {
    id: playerId,
    name: playerName,
    chips: 1000,
    hand: [],
    currentBet: 0,
    folded: false,
    allIn: false,
    lastAction: ''
  };
  room.players.push(player);
  players.set(playerId, { ...player, roomId: room.id, role: 'player' });
  return player;
}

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
}

function startNewRound(room) {
  const game = room.game;
  if (room.players.length < 2) {
    game.status = 'waiting';
    game.started = false;
    return { success: false };
  }

  game.round++;
  game.status = 'preflop';
  game.started = true;
  game.deck = shuffleDeck(createDeck());
  game.communityCards = [];
  game.pot = 0;
  game.currentBet = game.blinds.big;
  game.dealerIndex = (game.dealerIndex + 1) % room.players.length;
  game.sbIndex = (game.dealerIndex + 1) % room.players.length;
  game.bbIndex = (game.dealerIndex + 2) % room.players.length;

  room.players.forEach((p) => {
    p.hand = [game.deck.pop(), game.deck.pop()];
    p.currentBet = 0;
    p.folded = false;
    p.allIn = p.chips <= 0;
    p.lastAction = '';
  });

  placeBet(room, game.sbIndex, game.blinds.small);
  placeBet(room, game.bbIndex, game.blinds.big);

  room.players[game.sbIndex].lastAction = 'SB';
  room.players[game.bbIndex].lastAction = 'BB';
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;

  return { success: true };
}

function playerAction(room, playerIndex, action, amount = 0) {
  const player = room.players[playerIndex];
  const game = room.game;
  
  if (playerIndex !== game.currentPlayerIndex) {
    return { success: false, reason: '不是你的回合' };
  }
  
  switch (action) {
    case 'fold':
      player.folded = true;
      player.lastAction = '弃牌';
      break;
    case 'check':
      if (game.currentBet > player.currentBet) {
        return { success: false, reason: '无法过牌' };
      }
      player.lastAction = '过牌';
      break;
    case 'call':
      const callAmount = game.currentBet - player.currentBet;
      placeBet(room, playerIndex, callAmount);
      player.lastAction = '跟注';
      break;
    case 'raise':
      const raiseAmount = game.currentBet + (amount || game.blinds.big);
      placeBet(room, playerIndex, raiseAmount - player.currentBet);
      game.currentBet = raiseAmount;
      player.lastAction = `加注 ${raiseAmount}`;
      break;
    case 'allin':
      const allinAmount = player.chips;
      placeBet(room, playerIndex, allinAmount);
      game.currentBet = Math.max(game.currentBet, player.currentBet);
      player.lastAction = '全押';
      break;
  }
  
  // 移动到下一个玩家
  let nextIndex = (playerIndex + 1) % room.players.length;
  let loopCount = 0;
  while ((room.players[nextIndex].folded || room.players[nextIndex].allIn) && loopCount < room.players.length) {
    nextIndex = (nextIndex + 1) % room.players.length;
    loopCount++;
  }
  game.currentPlayerIndex = nextIndex;
  
  return { success: true };
}

function checkRoundEnd(room) {
  const remaining = room.players.filter(p => !p.folded);
  if (remaining.length === 1) {
    return { ended: true, winner: remaining[0] };
  }
  
  const activePlayers = room.players.filter(p => !p.folded && !p.allIn);
  const allCalled = room.players.every(p => 
    p.folded || p.allIn || p.currentBet === room.game.currentBet
  );
  
  if (allCalled && activePlayers.length > 0) {
    return { ended: true, advance: true };
  }
  
  return { ended: false };
}

function advanceGameStage(room) {
  const game = room.game;
  
  room.players.forEach(p => {
    p.currentBet = 0;
    if (!p.folded && !p.allIn) p.lastAction = '';
  });
  game.currentBet = 0;
  
  switch (game.status) {
    case 'preflop':
      game.status = 'flop';
      game.communityCards.push(game.deck.pop(), game.deck.pop(), game.deck.pop());
      break;
    case 'flop':
      game.status = 'turn';
      game.communityCards.push(game.deck.pop());
      break;
    case 'turn':
      game.status = 'river';
      game.communityCards.push(game.deck.pop());
      break;
    case 'river':
      game.status = 'showdown';
      return { showdown: true };
  }
  
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;
  return { showdown: false };
}

function determineWinner(room) {
  const activePlayers = room.players.filter(p => !p.folded);
  
  if (activePlayers.length === 1) {
    return [activePlayers[0]];
  }
  
  const results = activePlayers.map(p => ({
    player: p,
    hand: evaluateHand(p.hand, room.game.communityCards)
  }));
  
  results.sort((a, b) => b.hand.value - a.hand.value);
  
  const winners = [results[0].player];
  for (let i = 1; i < results.length; i++) {
    if (results[i].hand.value === results[0].hand.value) {
      winners.push(results[i].player);
    } else {
      break;
    }
  }
  
  return winners;
}

function endRound(room) {
  const winners = determineWinner(room);
  const winAmount = Math.floor(room.game.pot / winners.length);
  
  winners.forEach(w => {
    w.chips += winAmount;
  });
  
  room.game.status = 'showdown';
  return { winners, winAmount };
}

// ==================== 测试用例 ====================

function runTests() {
  console.log('🎮 开始游戏流程测试\n');
  
  rooms.clear();
  players.clear();
  
  let passed = 0;
  let failed = 0;

  // 准备游戏
  const room = getOrCreateRoom('TEST-GAME', 'HOST');
  addPlayer(room, 'P1', '玩家1');
  addPlayer(room, 'P2', '玩家2');
  startNewRound(room);
  
  console.log('游戏初始化完成');
  console.log(`底池: ${room.game.pot}, 当前回合: ${room.players[room.game.currentPlayerIndex].name}\n`);

  // 测试1: 翻牌前行动 - 玩家1跟注大盲
  console.log('测试1: 翻牌前 - 玩家1跟注');
  const action1 = playerAction(room, 0, 'call');
  if (action1.success && room.players[0].lastAction === '跟注') {
    console.log('  ✅ 跟注成功');
    console.log(`     - 玩家1下注: ${room.players[0].currentBet}, 剩余: ${room.players[0].chips}`);
    console.log(`     - 底池: ${room.game.pot}`);
    passed++;
  } else {
    console.log('  ❌ 跟注失败:', action1.reason);
    failed++;
  }

  // 测试2: 翻牌前行动 - 玩家2跟注
  console.log('测试2: 翻牌前 - 玩家2跟注');
  const action2 = playerAction(room, 1, 'call');
  if (action2.success && room.players[1].lastAction === '跟注') {
    console.log('  ✅ 跟注成功');
    console.log(`     - 玩家2下注: ${room.players[1].currentBet}, 剩余: ${room.players[1].chips}`);
    console.log(`     - 底池: ${room.game.pot}`);
    passed++;
  } else {
    console.log('  ❌ 跟注失败:', action2.reason);
    failed++;
  }

  // 测试3: 检查是否进入翻牌圈
  console.log('测试3: 进入翻牌圈');
  const checkResult = checkRoundEnd(room);
  if (checkResult.advance) {
    advanceGameStage(room);
    if (room.game.status === 'flop' && room.game.communityCards.length === 3) {
      console.log('  ✅ 进入翻牌圈，公共牌: ' + room.game.communityCards.map(c => c.rank + c.suit).join(' '));
      passed++;
    } else {
      console.log('  ❌ 翻牌圈状态错误');
      failed++;
    }
  } else {
    console.log('  ❌ 未进入下一阶段');
    failed++;
  }

  // 测试4: 翻牌圈 - 玩家1过牌
  console.log('测试4: 翻牌圈 - 玩家1过牌');
  room.game.currentPlayerIndex = 0;
  const action4 = playerAction(room, 0, 'check');
  if (action4.success && room.players[0].lastAction === '过牌') {
    console.log('  ✅ 过牌成功');
    passed++;
  } else {
    console.log('  ❌ 过牌失败:', action4.reason);
    failed++;
  }

  // 测试5: 翻牌圈 - 玩家2下注
  console.log('测试5: 翻牌圈 - 玩家2下注(40)');
  const action5 = playerAction(room, 1, 'raise', 40);
  if (action5.success && room.players[1].lastAction === '加注 40') {
    console.log('  ✅ 加注成功');
    console.log(`     - 当前注: ${room.game.currentBet}`);
    passed++;
  } else {
    console.log('  ❌ 加注失败:', action5.reason);
    failed++;
  }

  // 测试6: 翻牌圈 - 玩家1跟注
  console.log('测试6: 翻牌圈 - 玩家1跟注');
  room.game.currentPlayerIndex = 0;
  const action6 = playerAction(room, 0, 'call');
  if (action6.success) {
    console.log('  ✅ 跟注成功');
    console.log(`     - 底池: ${room.game.pot}`);
    passed++;
  } else {
    console.log('  ❌ 跟注失败:', action6.reason);
    failed++;
  }

  // 测试7: 检查进入转牌圈
  console.log('测试7: 进入转牌圈');
  const checkResult2 = checkRoundEnd(room);
  if (checkResult2.advance) {
    advanceGameStage(room);
    if (room.game.status === 'turn' && room.game.communityCards.length === 4) {
      console.log('  ✅ 进入转牌圈，公共牌: ' + room.game.communityCards.map(c => c.rank + c.suit).join(' '));
      passed++;
    } else {
      console.log('  ❌ 转牌圈状态错误');
      failed++;
    }
  } else {
    console.log('  ❌ 未进入下一阶段');
    failed++;
  }

  // 测试8: 转牌圈 - 玩家1过牌
  console.log('测试8: 转牌圈 - 玩家1过牌');
  room.game.currentPlayerIndex = 0;
  const action8 = playerAction(room, 0, 'check');
  if (action8.success) {
    console.log('  ✅ 过牌成功');
    passed++;
  } else {
    console.log('  ❌ 过牌失败:', action8.reason);
    failed++;
  }

  // 测试9: 转牌圈 - 玩家2过牌
  console.log('测试9: 转牌圈 - 玩家2过牌');
  room.game.currentPlayerIndex = 1;
  const action9 = playerAction(room, 1, 'check');
  if (action9.success) {
    console.log('  ✅ 过牌成功');
    passed++;
  } else {
    console.log('  ❌ 过牌失败:', action9.reason);
    failed++;
  }

  // 测试10: 进入河牌圈
  console.log('测试10: 进入河牌圈');
  const checkResult3 = checkRoundEnd(room);
  if (checkResult3.advance) {
    advanceGameStage(room);
    if (room.game.status === 'river' && room.game.communityCards.length === 5) {
      console.log('  ✅ 进入河牌圈，公共牌: ' + room.game.communityCards.map(c => c.rank + c.suit).join(' '));
      passed++;
    } else {
      console.log('  ❌ 河牌圈状态错误');
      failed++;
    }
  } else {
    console.log('  ❌ 未进入下一阶段');
    failed++;
  }

  // 测试11: 河牌圈行动
  console.log('测试11: 河牌圈 - 玩家1下注(50)');
  room.game.currentPlayerIndex = 0;
  const action11 = playerAction(room, 0, 'raise', 50);
  if (action11.success) {
    console.log('  ✅ 下注成功');
    passed++;
  } else {
    console.log('  ❌ 下注失败:', action11.reason);
    failed++;
  }

  // 测试12: 河牌圈 - 玩家2跟注
  console.log('测试12: 河牌圈 - 玩家2跟注');
  room.game.currentPlayerIndex = 1;
  const action12 = playerAction(room, 1, 'call');
  if (action12.success) {
    console.log('  ✅ 跟注成功');
    console.log(`     - 底池: ${room.game.pot}`);
    passed++;
  } else {
    console.log('  ❌ 跟注失败:', action12.reason);
    failed++;
  }

  // 测试13: 进入摊牌
  console.log('测试13: 进入摊牌阶段');
  const checkResult4 = checkRoundEnd(room);
  if (checkResult4.advance) {
    const result = advanceGameStage(room);
    if (result.showdown && room.game.status === 'showdown') {
      console.log('  ✅ 进入摊牌阶段');
      console.log(`     - 公共牌: ${room.game.communityCards.map(c => c.rank + c.suit).join(' ')}`);
      console.log(`     - 玩家1手牌: ${room.players[0].hand.map(c => c.rank + c.suit).join(' ')}`);
      console.log(`     - 玩家2手牌: ${room.players[1].hand.map(c => c.rank + c.suit).join(' ')}`);
      passed++;
    } else {
      console.log('  ❌ 摊牌阶段状态错误');
      failed++;
    }
  } else {
    console.log('  ❌ 未进入摊牌');
    failed++;
  }

  // 测试14: 判定赢家
  console.log('测试14: 判定赢家');
  const endResult = endRound(room);
  if (endResult.winners && endResult.winners.length > 0) {
    console.log('  ✅ 判定赢家成功');
    console.log(`     - 赢家: ${endResult.winners.map(w => w.name).join(', ')}`);
    console.log(`     - 赢得筹码: ${endResult.winAmount}`);
    passed++;
  } else {
    console.log('  ❌ 判定赢家失败');
    failed++;
  }

  // 测试15: 全押功能
  console.log('测试15: 全押功能');
  rooms.clear();
  players.clear();
  const room2 = getOrCreateRoom('TEST-ALLIN', 'HOST');
  addPlayer(room2, 'P1', '玩家1');
  addPlayer(room2, 'P2', '玩家2');
  room2.players[0].chips = 100;
  startNewRound(room2);
  
  // 玩家1 all-in
  const allinAction = playerAction(room2, 0, 'allin');
  if (allinAction.success && room2.players[0].allIn && room2.players[0].chips === 0) {
    console.log('  ✅ 全押成功');
    console.log(`     - 玩家1全押: ${room2.players[0].currentBet}`);
    console.log(`     - 当前注: ${room2.game.currentBet}`);
    passed++;
  } else {
    console.log('  ❌ 全押失败:', allinAction.reason);
    failed++;
  }

  // 测试16: 弃牌功能
  console.log('测试16: 弃牌功能');
  rooms.clear();
  players.clear();
  const room3 = getOrCreateRoom('TEST-FOLD', 'HOST');
  addPlayer(room3, 'P1', '玩家1');
  addPlayer(room3, 'P2', '玩家2');
  startNewRound(room3);
  
  const foldAction = playerAction(room3, 0, 'fold');
  if (foldAction.success && room3.players[0].folded && room3.players[0].lastAction === '弃牌') {
    console.log('  ✅ 弃牌成功');
    console.log(`     - 玩家1状态: ${room3.players[0].folded ? '已弃牌' : '游戏中'}`);
    console.log(`     - 玩家2回合: ${room3.game.currentPlayerIndex === 1 ? '是' : '否'}`);
    passed++;
  } else {
    console.log('  ❌ 弃牌失败:', foldAction.reason);
    failed++;
  }

  // 测试17: 弃牌后只剩1人判定胜利
  console.log('测试17: 弃牌后只剩1人判定胜利');
  room3.players[1].currentBet = room3.game.currentBet; // 玩家2跟注
  playerAction(room3, 1, 'call');
  
  const foldCheck = checkRoundEnd(room3);
  if (foldCheck.ended && foldCheck.winner.name === '玩家2') {
    console.log('  ✅ 正确判定胜利者');
    console.log(`     - 赢家: ${foldCheck.winner.name}`);
    passed++;
  } else {
    console.log('  ❌ 胜利判定错误');
    failed++;
  }

  console.log('\n========================================');
  console.log(`测试完成: ${passed} 通过, ${failed} 失败`);
  console.log('========================================\n');

  return { passed, failed };
}

// 运行测试
if (require.main === module) {
  runTests();
}

module.exports = { runTests };
