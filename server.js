const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// 游戏状态管理
const rooms = new Map();
const players = new Map();

// 扑克牌工具
const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const DEFAULT_MAX_PLAYERS = 12;

// 创建牌组
function createDeck() {
  const deck = [];
  for (let suit of SUITS) {
    for (let rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

// 洗牌
function shuffleDeck(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// 牌型评估（5 张牌）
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

// 获取组合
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

// 评估手牌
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

// 获取或创建房间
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
        started: false,
        waitingForHost: false
      }
    });
    console.log(`🏠 创建新房间：${roomId}`);
  }
  return rooms.get(roomId);
}

// 下注圈状态追踪
function initBettingRound(room) {
  const game = room.game;
  room.players.forEach(p => {
    p.currentBet = 0;
    // 注意：p.folded 不在这里重置，弃牌状态要保持到本局结束
    p.allIn = p.chips <= 0;
    p.acted = false; // 重置已行动标记
    p.lastAction = p.folded ? '弃牌' : ''; // 弃牌玩家保留标记
  });
  game.currentBet = 0;
  game.hasRaised = false; // 标记本轮是否有人加注
  game.lastAggressorIndex = -1; // 最后一位加注者
}

// 下注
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

  // 如果有人加注或全押，更新最高下注额和标记
  if (player.currentBet > game.currentBet) {
    game.currentBet = player.currentBet;
    game.hasRaised = true;
    game.lastAggressorIndex = playerIndex;
  }
}

// 开始新牌局
function startNewRound(room) {
  const game = room.game;
  if (room.players.length < 2) {
    game.status = 'waiting';
    game.started = false;
    console.log(`⚠️ 玩家不足，无法开始：${room.players.length}人`);
    return;
  }

  console.log(`🃏 开始第 ${game.round + 1} 局`);

  game.round++;
  game.status = 'preflop';
  game.started = true;
  game.deck = shuffleDeck(createDeck());
  game.communityCards = [];
  game.pot = 0;
  game.currentBet = 0;
  game.dealerIndex = (game.dealerIndex + 1) % room.players.length;
  game.sbIndex = (game.dealerIndex + 1) % room.players.length;
  game.bbIndex = (game.dealerIndex + 2) % room.players.length;
  game.hasRaised = false;
  game.lastAggressorIndex = -1;

  // 初始化下注圈状态
  initBettingRound(room);
  
  // 发牌 - 关键：单独发送手牌给每个玩家
  room.players.forEach((p, index) => {
    p.hand = [game.deck.pop(), game.deck.pop()];
    p.currentBet = 0;
    p.folded = false;
    p.allIn = p.chips <= 0;
    p.lastAction = '';
    console.log(`📇 玩家 ${p.name} 的底牌：${p.hand.map(c => c.rank + c.suit).join(' ')}`);

    // 单独发送手牌给每个玩家（只有自己能看）
    const socket = io.sockets.sockets.get(p.id);
    if (socket) {
      socket.emit('dealHand', { hand: p.hand });
      console.log(`📤 发送手牌给 ${p.name}`);
    }
  });

  // 放置盲注
  placeBet(room, game.sbIndex, game.blinds.small);
  placeBet(room, game.bbIndex, game.blinds.big);

  // 标记大盲注为加注者（因为大盲注是初始下注，不算加注）
  game.hasRaised = false;
  game.lastAggressorIndex = game.bbIndex;

  room.players[game.sbIndex].lastAction = 'SB';
  room.players[game.bbIndex].lastAction = 'BB';

  // 大盲注后开始下注圈
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;

  // 跳过已弃牌或全押的玩家
  game.currentPlayerIndex = findNextActivePlayer(room, game.currentPlayerIndex);

  broadcastGameState(room);

  io.to(room.id).emit('gameMessage', {
    type: 'roundStart',
    message: `🃏 第 ${game.round} 局开始！小盲：${room.players[game.sbIndex].name}，大盲：${room.players[game.bbIndex].name}`
  });
}

// 查找下一个活跃玩家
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

// 获取当前玩家可用的行动选项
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

// 广播游戏状态（不发送手牌）
function broadcastGameState(room) {
  const state = {
    roomId: room.id,
    hostId: room.hostId,
    maxPlayers: room.maxPlayers,
    players: room.players.map((p, index) => ({
      id: p.id,
      name: p.name,
      chips: p.chips,
      currentBet: p.currentBet,
      folded: p.folded,
      allIn: p.allIn,
      lastAction: p.lastAction,
      isReady: p.isReady,
      isDealer: index === room.game.dealerIndex,
      isSB: index === room.game.sbIndex,
      isBB: index === room.game.bbIndex,
      isCurrentTurn: index === room.game.currentPlayerIndex
    })),
    spectators: room.spectators.map(s => ({ id: s.id, name: s.name })),
    spectatorQueue: room.spectatorQueue.map(id => {
      const s = room.spectators.find(spec => spec.id === id);
      return s ? { id: s.id, name: s.name } : null;
    }).filter(Boolean),
    game: {
      status: room.game.status,
      round: room.game.round,
      communityCards: room.game.communityCards,
      pot: room.game.pot,
      currentBet: room.game.currentBet,
      blinds: room.game.blinds,
      dealerIndex: room.game.dealerIndex,
      sbIndex: room.game.sbIndex,
      bbIndex: room.game.bbIndex,
      currentPlayerIndex: room.game.currentPlayerIndex,
      started: room.game.started,
      waitingForHost: room.game.waitingForHost
    }
  };
  
  io.to(room.id).emit('gameState', state);
}

// 确定赢家
function determineWinner(room) {
  const activePlayers = room.players.filter(p => !p.folded);
  
  if (activePlayers.length === 1) {
    return [{
      player: activePlayers[0],
      hand: evaluateHand(activePlayers[0].hand, room.game.communityCards)
    }];
  }
  
  const evaluations = activePlayers.map(p => ({
    player: p,
    hand: evaluateHand(p.hand, room.game.communityCards)
  }));
  
  evaluations.sort((a, b) => b.hand.value - a.hand.value);
  
  const bestValue = evaluations[0].hand.value;
  const winners = evaluations.filter(e => e.hand.value === bestValue);
  
  return winners;
}

// 结束牌局
function endRound(room) {
  const winners = determineWinner(room);
  const winAmount = Math.floor(room.game.pot / winners.length);
  
  console.log(`🏆 牌局结束，赢家：${winners.map(w => w.player.name).join(', ')}`);
  
  winners.forEach(w => {
    w.player.chips += winAmount;
  });
  
  room.game.status = 'showdown';

  // 检查筹码为0的玩家，转为观众
  const bankruptPlayers = room.players.filter(p => p.chips <= 0 && !winners.includes(w => w.player === p));
  bankruptPlayers.forEach(p => {
    p.role = 'spectator';
    p.chips = 0;
    p.allIn = true;
    p.folded = true;
    room.spectators.push({ id: p.id, name: p.name });
    io.to(room.id).emit('gameMessage', {
      type: 'info',
      message: `💸 ${p.name} 筹码归零，已转为观众`
    });
    console.log(`💸 玩家 ${p.name} 筹码归零，转为观众`);
  });
  room.players = room.players.filter(p => p.chips > 0);
  
  io.to(room.id).emit('roundEnd', {
    winners: winners.map(w => ({
      id: w.player.id,
      name: w.player.name,
      hand: w.player.hand,
      handType: w.hand.name,
      handValue: w.hand.value
    })),
    winAmount,
    communityCards: room.game.communityCards
  });
  
  io.to(room.id).emit('gameMessage', {
    type: 'roundEnd',
    message: `🏆 赢家：${winners.map(w => `${w.player.name} (${w.hand.name})`).join('、')}，赢得 ${winAmount} 筹码！`
  });

  processSpectatorQueue(room);

  // 重置所有玩家准备状态，等待房主开启下一局
  setTimeout(() => {
    room.players.forEach(p => { p.isReady = false; });
    room.game.status = 'waiting';
    room.game.started = false;
    broadcastGameState(room);
    io.to(room.id).emit('gameMessage', {
      type: 'info',
      message: '⌛ 请玩家重新准备，由房主开始下一局'
    });
  }, 3000);
}

// 处理观众排队
function processSpectatorQueue(room) {
  if (room.spectatorQueue.length === 0) return;
  
  const emptySeats = room.maxPlayers - room.players.length;
  if (emptySeats > 0) {
    const toPromote = room.spectatorQueue.splice(0, emptySeats);
    toPromote.forEach(spectatorId => {
      const socket = io.sockets.sockets.get(spectatorId);
      if (socket) {
        const specInfo = room.spectators.find(s => s.id === spectatorId);
        if (specInfo) {
          room.spectators = room.spectators.filter(s => s.id !== spectatorId);
          const playerInfo = {
            ...specInfo,
            chips: 1000,
            hand: [],
            currentBet: 0,
            folded: false,
            allIn: false,
            acted: false
          };
          room.players.push(playerInfo);
          players.set(spectatorId, { ...playerInfo, roomId: room.id, role: 'player' });
          
          socket.emit('roleChanged', { role: 'player', chips: 1000 });
          
          io.to(room.id).emit('gameMessage', {
            type: 'playerJoin',
            message: `🎮 ${specInfo.name} 加入牌局！`
          });
        }
      }
    });
    
    broadcastGameState(room);
  }
}

// 推进游戏阶段
function advanceGameStage(room) {
  const game = room.game;

  // 重置下注圈状态
  initBettingRound(room);

  switch (game.status) {
    case 'preflop':
      game.status = 'flop';
      game.communityCards.push(game.deck.pop(), game.deck.pop(), game.deck.pop());
      console.log(`📋 翻牌：${game.communityCards.map(c => c.rank + c.suit).join(' ')}`);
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
      endRound(room);
      return;
  }

  // 从大盲注后开始下注圈
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;
  game.currentPlayerIndex = findNextActivePlayer(room, game.currentPlayerIndex);

  broadcastGameState(room);
}

// 处理下注圈的轮转和结束判定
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

  // 检查是否所有非全押玩家都行动过且下注额相等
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

  console.log(`🔍 下注圈状态检查：
    - hasRaised: ${game.hasRaised}
    - allCalled: ${allCalled}
    - allNonAllInActed: ${allNonAllInActed}
    - currentBet: ${game.currentBet}
    - 当前玩家: ${room.players[game.currentPlayerIndex].name}`);

  // 下注圈结束条件：
  // 1. 所有活跃玩家（非弃牌）且非全押的人，其下注额都等于当前最高注，且都已经「表过态」(acted = true)
  const settlingFinished = room.players.every(p => 
    p.folded || p.allIn || (p.currentBet === game.currentBet && p.acted)
  );

  // 检查是否所有人都全押了（或者只剩一人没全押但不需要行动了）
  const allInSettle = activePlayers.length > 1 && nonAllInPlayers.length <= 1 && allCalled;

  if (settlingFinished || allInSettle) {
    console.log(`✅ 下注圈达到平衡，等待房主发牌...`);
    game.waitingForHost = true;
    broadcastGameState(room);
  } else {
    // 继续轮转到下一个玩家（从当前玩家的下一个位置开始找）
    console.log(`🔄 轮转到下一个玩家`);
    const nextIndex = (game.currentPlayerIndex + 1) % room.players.length;
    game.currentPlayerIndex = findNextActivePlayer(room, nextIndex);
    broadcastGameState(room);
  }
}

// Socket.IO 连接处理
io.on('connection', (socket) => {
  console.log(`🔌 玩家连接：${socket.id}`);
  
  // 创建房间
  socket.on('createRoom', ({ roomId, playerName }) => {
    console.log(`📝 创建房间请求：roomId=${roomId}, playerName=${playerName}`);
    
    if (rooms.has(roomId)) {
      console.log(`⚠️ 房间 ${roomId} 已存在`);
      socket.emit('roomExists', { roomId });
      return;
    }
    
    const room = getOrCreateRoom(roomId, socket.id);
    console.log(`🏠 创建新房间：${roomId}, 房主：${playerName}`);
    
    const playerInfo = {
      id: socket.id,
      name: playerName,
      chips: 1000,
      hand: [],
      currentBet: 0,
      folded: false,
      allIn: false,
      lastAction: '',
      isReady: false,
      acted: false
    };
    
    room.players.push(playerInfo);
    players.set(socket.id, { ...playerInfo, roomId: room.id, role: 'player', isHost: true });
    
    socket.join(roomId);
    
    socket.emit('joined', {
      playerId: socket.id,
      roomId: room.id,
      role: 'player',
      isHost: true,
      maxPlayers: room.maxPlayers,
      hand: []
    });
    
    broadcastGameState(room);
    
    io.to(roomId).emit('gameMessage', {
      type: 'roomCreated',
      message: `🏠 ${playerName} 创建了房间 ${roomId}，等待其他玩家加入并准备`
    });
    
    console.log(`📊 房间 ${roomId} 当前玩家数：${room.players.length}/${room.maxPlayers}`);
  });
  
  // 加入房间
  socket.on('joinRoom', ({ roomId, playerName, role }) => {
    console.log(`📝 加入房间请求：roomId=${roomId}, playerName=${playerName}, role=${role}`);
    
    const room = rooms.get(roomId);
    if (!room) {
      socket.emit('error', { message: '房间不存在' });
      return;
    }
    
    const isPlayer = role === 'player';
    let actualRole = role;
    
    if (isPlayer && room.players.length >= room.maxPlayers) {
      actualRole = 'spectator';
      socket.emit('info', { message: '房间已满，您将以观众身份加入', canQueue: true });
    }

    // 若原房主已断线，将本玩家升为新房主
    const originalHostSocket = io.sockets.sockets.get(room.hostId);
    if (actualRole === 'player' && !originalHostSocket) {
      room.hostId = socket.id;
      console.log(`👑 原房主已断线，${playerName} 成为新房主`);
    }
    
    const userInfo = {
      id: socket.id,
      name: playerName,
      chips: actualRole === 'player' ? 1000 : 0,
      hand: [],
      currentBet: 0,
      folded: (actualRole === 'player' && room.game.started) ? true : false,
      allIn: false,
      isReady: false,
      acted: false
    };
    
    if (actualRole === 'player') {
      room.players.push(userInfo);
      players.set(socket.id, { ...userInfo, roomId: room.id, role: 'player', isHost: socket.id === room.hostId });
      console.log(`✅ ${playerName} 作为玩家加入，当前玩家数：${room.players.length}`);
    } else {
      room.spectators.push(userInfo);
      players.set(socket.id, { ...userInfo, roomId: room.id, role: 'spectator' });
    }
    
    socket.join(roomId);
    
    // 如果游戏已开始，发送当前手牌
    const playerHand = (actualRole === 'player' && room.game.started && userInfo.hand) 
      ? userInfo.hand : [];
    
    socket.emit('joined', {
      playerId: socket.id,
      roomId: room.id,
      role: actualRole,
      isHost: socket.id === room.hostId,
      hand: playerHand
    });
    
    broadcastGameState(room);
    
    io.to(roomId).emit('gameMessage', {
      type: 'playerJoin',
      message: `${actualRole === 'player' ? '🎮' : '👁️'} ${playerName} 加入了房间`
    });
    
  });
  
  // 玩家切换准备状态
  socket.on('toggleReady', ({ roomId }) => {
    const room = rooms.get(roomId);
    const playerInfo = players.get(socket.id);
    if (!room || !playerInfo || playerInfo.role !== 'player') return;
    if (room.game.started) return; // 游戏进行中不能切换准备

    const p = room.players.find(p => p.id === socket.id);
    if (!p) return;
    p.isReady = !p.isReady;
    playerInfo.isReady = p.isReady;
    console.log(`✋ ${p.name} 准备状态：${p.isReady}`);

    io.to(roomId).emit('gameMessage', {
      type: 'ready',
      message: `${p.isReady ? '✅' : '❌'} ${p.name} ${p.isReady ? '已准备' : '取消准备'}`
    });
    broadcastGameState(room);
  });

  // 房主启动游戏
  socket.on('startGame', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostId !== socket.id) {
      socket.emit('error', { message: '只有房主可以开始游戏' });
      return;
    }
    if (room.game.started) {
      socket.emit('error', { message: '游戏已在进行中' });
      return;
    }
    if (room.players.length < 2) {
      socket.emit('error', { message: '至少需要 2 名玩家才能开始' });
      return;
    }
    const notReady = room.players.filter(p => !p.isReady);
    if (notReady.length > 0) {
      socket.emit('error', { message: `还有玩家未准备：${notReady.map(p => p.name).join(', ')}` });
      return;
    }
    console.log(`🎮 房主 ${socket.id} 开始游戏`);
    startNewRound(room);
  });

  // 房主修改最大人数
  socket.on('updateMaxPlayers', ({ roomId, maxPlayers }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostId !== socket.id) {
      socket.emit('error', { message: '只有房主可以修改人数' });
      return;
    }
    
    maxPlayers = Math.min(Math.max(room.players.length, parseInt(maxPlayers) || 12), 12);
    room.maxPlayers = maxPlayers;
    
    broadcastGameState(room);
    
    io.to(room.id).emit('gameMessage', {
      type: 'settings',
      message: `⚙️ 房主将最大人数修改为 ${maxPlayers}`
    });
    
    processSpectatorQueue(room);
  });
  
  // 观众排队
  socket.on('joinQueue', ({ roomId }) => {
    const room = rooms.get(roomId);
    const playerInfo = players.get(socket.id);
    if (!room || !playerInfo || playerInfo.role !== 'spectator') return;
    
    if (!room.spectatorQueue.includes(socket.id)) {
      room.spectatorQueue.push(socket.id);
      broadcastGameState(room);
      
      io.to(room.id).emit('gameMessage', {
        type: 'queue',
        message: `📋 ${playerInfo.name} 加入排队，当前排队：${room.spectatorQueue.length}人`
      });
    }
  });
  
  // 离开排队
  socket.on('leaveQueue', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    
    const index = room.spectatorQueue.indexOf(socket.id);
    if (index > -1) {
      room.spectatorQueue.splice(index, 1);
      broadcastGameState(room);
    }
  });
  
  // 玩家行动
  socket.on('playerAction', ({ roomId, action, amount }) => {
    const playerInfo = players.get(socket.id);
    if (!playerInfo || playerInfo.role !== 'player') return;

    const room = rooms.get(roomId);
    if (!room || !room.game.started) return;

    const playerIndex = room.players.findIndex(p => p.id === socket.id);
    if (playerIndex === -1 || playerIndex !== room.game.currentPlayerIndex) return;

    const game = room.game;

    switch (action) {
      case 'fold':
        room.players[playerIndex].folded = true;
        room.players[playerIndex].lastAction = '弃牌';
        break;
      case 'check':
        // 只有在无人加注时才能过牌
        if (game.currentBet > room.players[playerIndex].currentBet) {
          console.log(`❌ 玩家 ${room.players[playerIndex].name} 尝试过牌但需要跟注 ${game.currentBet}`);
          broadcastGameState(room);
          return;
        }
        room.players[playerIndex].lastAction = '过牌';
        break;
      case 'call':
        const callAmount = game.currentBet - room.players[playerIndex].currentBet;
        placeBet(room, playerIndex, callAmount);
        room.players[playerIndex].lastAction = '跟注';
        break;
      case 'raise':
        const raiseAmount = game.currentBet + (amount || game.blinds.big);
        placeBet(room, playerIndex, raiseAmount - room.players[playerIndex].currentBet);
        game.currentBet = raiseAmount;
        room.players[playerIndex].lastAction = `加注 ${raiseAmount}`;
        break;
      case 'bet':
        // 纯下注（无人加注时）
        if (game.currentBet > 0) {
          console.log(`❌ 玩家 ${room.players[playerIndex].name} 尝试下注但当前已有下注`);
          broadcastGameState(room);
          return;
        }
        placeBet(room, playerIndex, amount);
        game.currentBet = amount;
        room.players[playerIndex].lastAction = `下注 ${amount}`;
        break;
      case 'allin':
        const allinAmount = room.players[playerIndex].chips;
        placeBet(room, playerIndex, allinAmount);
        room.players[playerIndex].lastAction = '全押';
        break;
    }

    // 即使是弃牌也算是一次行动
    room.players[playerIndex].acted = true;

    // 如果有人加注或全押，重置其他所有活跃玩家（非弃牌、非全押）的 acted 状态
    if (action === 'raise' || action === 'allin' || action === 'bet') {
      const currentHighestBet = room.game.currentBet;
      room.players.forEach((p, idx) => {
        if (idx !== playerIndex && !p.folded && !p.allIn) {
          p.acted = false;
        }
      });
    }

    // 处理下注圈轮转和结束判定
    processBettingRound(room);

    broadcastGameState(room);
  });

  // 房主推进下一阶段
  socket.on('nextStage', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostId !== socket.id) return;
    if (!room.game.waitingForHost) return;

    room.game.waitingForHost = false;
    advanceGameStage(room);
  });
  socket.on('chatMessage', ({ roomId, message }) => {
    const playerInfo = players.get(socket.id);
    if (!playerInfo) return;
    
    io.to(roomId).emit('chatMessage', {
      name: playerInfo.name,
      message,
      role: playerInfo.role,
      timestamp: Date.now()
    });
  });
  
  // 玩家离开
  socket.on('leaveRoom', ({ roomId }) => {
    const room = rooms.get(roomId);
    const playerInfo = players.get(socket.id);
    if (!room || !playerInfo) return;
    
    if (playerInfo.role === 'player') {
      room.players = room.players.filter(p => p.id !== socket.id);
      
      if (room.game.dealerIndex >= room.players.length) {
        room.game.dealerIndex = 0;
      }
      
      io.to(room.id).emit('gameMessage', {
        type: 'playerLeave',
        message: `🚪 ${playerInfo.name} 离开了牌局`
      });
      
      if (room.players.length < 2) {
        room.game.status = 'waiting';
        room.game.started = false;
        broadcastGameState(room);
      }
    } else {
      room.spectators = room.spectators.filter(s => s.id !== socket.id);
      room.spectatorQueue = room.spectatorQueue.filter(id => id !== socket.id);
    }
    
    players.delete(socket.id);
    broadcastGameState(room);
  });
  
  // 断开连接
  socket.on('disconnect', () => {
    const playerInfo = players.get(socket.id);
    if (playerInfo) {
      const room = rooms.get(playerInfo.roomId);
      if (room) {
        if (playerInfo.role === 'player') {
          room.players = room.players.filter(p => p.id !== socket.id);
          if (room.players.length < 2) {
            room.game.status = 'waiting';
            room.game.started = false;
          }
        } else {
          room.spectators = room.spectators.filter(s => s.id !== socket.id);
          room.spectatorQueue = room.spectatorQueue.filter(id => id !== socket.id);
        }
        broadcastGameState(room);
      }
      players.delete(socket.id);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🎰 德州扑克服务器运行在 http://localhost:${PORT}`);
  console.log(`📝 玩家准备后由房主开始游戏`);
});
