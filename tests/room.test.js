// 房间管理测试

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const DEFAULT_MAX_PLAYERS = 12;

// 模拟游戏状态管理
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

// 房间管理函数
function getOrCreateRoom(roomId, hostId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      hostId,
      maxPlayers: DEFAULT_MAX_PLAYERS,
      players: [],
      spectators: [],
      spectatorQueue: [],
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

function addPlayerToRoom(room, playerId, playerName, role = 'player') {
  // 检查房间是否已满
  if (role === 'player' && room.players.length >= room.maxPlayers) {
    return null;
  }

  const playerInfo = {
    id: playerId,
    name: playerName,
    chips: role === 'player' ? 1000 : 0,
    hand: [],
    currentBet: 0,
    folded: false,
    allIn: false,
    lastAction: ''
  };

  if (role === 'player') {
    room.players.push(playerInfo);
    players.set(playerId, { ...playerInfo, roomId: room.id, role, isHost: false });
  } else {
    room.spectators.push(playerInfo);
    players.set(playerId, { ...playerInfo, roomId: room.id, role });
  }

  return playerInfo;
}

function removePlayerFromRoom(room, playerId) {
  const playerIndex = room.players.findIndex(p => p.id === playerId);
  if (playerIndex > -1) {
    const [removed] = room.players.splice(playerIndex, 1);
    players.delete(playerId);
    return removed;
  }
  return null;
}

function startNewRound(room) {
  const game = room.game;
  if (room.players.length < 2) {
    game.status = 'waiting';
    game.started = false;
    return { success: false, reason: '玩家不足' };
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

  // 发牌
  room.players.forEach((p, index) => {
    p.hand = [game.deck.pop(), game.deck.pop()];
    p.currentBet = 0;
    p.folded = false;
    p.allIn = p.chips <= 0;
    p.lastAction = '';
  });

  // 放置盲注
  const actualSB = Math.min(game.blinds.small, room.players[game.sbIndex].chips);
  const actualBB = Math.min(game.blinds.big, room.players[game.bbIndex].chips);
  room.players[game.sbIndex].chips -= actualSB;
  room.players[game.sbIndex].currentBet = actualSB;
  room.players[game.bbIndex].chips -= actualBB;
  room.players[game.bbIndex].currentBet = actualBB;
  game.pot = actualSB + actualBB;

  room.players[game.sbIndex].lastAction = 'SB';
  room.players[game.bbIndex].lastAction = 'BB';

  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;

  return { success: true, gameState: game };
}

// ==================== 测试用例 ====================

function runTests() {
  console.log('🏠 开始房间管理测试\n');
  
  // 清理状态
  rooms.clear();
  players.clear();
  
  let passed = 0;
  let failed = 0;

  // 测试1: 创建房间
  console.log('测试1: 创建房间');
  const room = getOrCreateRoom('TEST-001', 'HOST-001');
  if (room && room.id === 'TEST-001') {
    console.log('  ✅ 房间创建成功');
    passed++;
  } else {
    console.log('  ❌ 房间创建失败');
    failed++;
  }

  // 测试2: 玩家加入房间
  console.log('测试2: 玩家加入房间');
  const player1 = addPlayerToRoom(room, 'PLAYER-001', '测试玩家1', 'player');
  if (room.players.length === 1 && player1.name === '测试玩家1') {
    console.log('  ✅ 玩家加入成功');
    passed++;
  } else {
    console.log('  ❌ 玩家加入失败');
    failed++;
  }

  // 测试3: 观众加入房间
  console.log('测试3: 观众加入房间');
  const spectator1 = addPlayerToRoom(room, 'SPECTATOR-001', '测试观众1', 'spectator');
  const spectatorInfo = players.get('SPECTATOR-001');
  if (room.spectators.length === 1 && spectatorInfo && spectatorInfo.role === 'spectator') {
    console.log('  ✅ 观众加入成功');
    passed++;
  } else {
    console.log('  ❌ 观众加入失败', { spectators: room.spectators.length, info: spectatorInfo });
    failed++;
  }

  // 测试4: 第二玩家加入（达到2人）
  console.log('测试4: 第二玩家加入');
  const player2 = addPlayerToRoom(room, 'PLAYER-002', '测试玩家2', 'player');
  if (room.players.length === 2) {
    console.log('  ✅ 第二玩家加入成功');
    passed++;
  } else {
    console.log('  ❌ 第二玩家加入失败');
    failed++;
  }

  // 测试5: 自动开始游戏（2人自动开始）
  console.log('测试5: 2人自动开始游戏');
  const startResult = startNewRound(room);
  if (startResult.success && room.game.started && room.game.status === 'preflop') {
    console.log('  ✅ 游戏自动开始');
    console.log(`     - 回合: ${room.game.round}`);
    console.log(`     - 状态: ${room.game.status}`);
    console.log(`     - 底池: ${room.game.pot}`);
    console.log(`     - 小盲: ${room.players[room.game.sbIndex].name}`);
    console.log(`     - 大盲: ${room.players[room.game.bbIndex].name}`);
    passed++;
  } else {
    console.log('  ❌ 游戏自动开始失败:', startResult.reason);
    failed++;
  }

  // 测试6: 发牌验证
  console.log('测试6: 发牌验证');
  const allHaveCards = room.players.every(p => p.hand && p.hand.length === 2);
  const noDuplicateCards = (() => {
    const allCards = room.players.flatMap(p => p.hand.map(c => c.rank + c.suit));
    return new Set(allCards).size === allCards.length;
  })();
  
  if (allHaveCards && noDuplicateCards) {
    console.log('  ✅ 每人2张手牌，无重复');
    room.players.forEach((p, i) => {
      console.log(`     - ${p.name}: ${p.hand[0].rank}${p.hand[0].suit}, ${p.hand[1].rank}${p.hand[1].suit}`);
    });
    passed++;
  } else {
    console.log('  ❌ 发牌验证失败');
    failed++;
  }

  // 测试7: 盲注验证
  console.log('测试7: 盲注验证');
  const sbPlayer = room.players[room.game.sbIndex];
  const bbPlayer = room.players[room.game.bbIndex];
  if (sbPlayer.lastAction === 'SB' && bbPlayer.lastAction === 'BB') {
    console.log('  ✅ 盲注设置正确');
    console.log(`     - 小盲: ${sbPlayer.name}, 下注: ${sbPlayer.currentBet}, 剩余: ${sbPlayer.chips}`);
    console.log(`     - 大盲: ${bbPlayer.name}, 下注: ${bbPlayer.currentBet}, 剩余: ${bbPlayer.chips}`);
    passed++;
  } else {
    console.log('  ❌ 盲注设置错误');
    failed++;
  }

  // 测试8: 玩家离开房间
  console.log('测试8: 玩家离开房间');
  const removed = removePlayerFromRoom(room, 'PLAYER-001');
  if (removed && room.players.length === 1) {
    console.log('  ✅ 玩家离开成功');
    passed++;
  } else {
    console.log('  ❌ 玩家离开失败');
    failed++;
  }

  // 测试9: 玩家不足时无法开始
  console.log('测试9: 玩家不足时无法开始');
  const startResult2 = startNewRound(room);
  if (!startResult2.success && startResult2.reason === '玩家不足') {
    console.log('  ✅ 玩家不足正确阻止游戏开始');
    passed++;
  } else {
    console.log('  ❌ 玩家不足检测失败');
    failed++;
  }

  // 测试10: 房间最大人数限制
  console.log('测试10: 房间最大人数限制');
  const room2 = getOrCreateRoom('TEST-002', 'HOST-002');
  room2.maxPlayers = 4;
  for (let i = 1; i <= 5; i++) {
    addPlayerToRoom(room2, `PLAYER-${i}`, `玩家${i}`, 'player');
  }
  if (room2.players.length === 4) {
    console.log('  ✅ 最大人数限制生效');
    passed++;
  } else {
    console.log('  ❌ 最大人数限制失败:', room2.players.length);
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

module.exports = { 
  runTests, 
  getOrCreateRoom, 
  addPlayerToRoom, 
  removePlayerFromRoom,
  startNewRound 
};
