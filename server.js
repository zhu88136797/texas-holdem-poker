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
        started: false
      }
    });
    console.log(`🏠 创建新房间：${roomId}`);
  }
  return rooms.get(roomId);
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
  game.currentBet = game.blinds.big;
  game.dealerIndex = (game.dealerIndex + 1) % room.players.length;
  game.sbIndex = (game.dealerIndex + 1) % room.players.length;
  game.bbIndex = (game.dealerIndex + 2) % room.players.length;
  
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
  
  room.players[game.sbIndex].lastAction = 'SB';
  room.players[game.bbIndex].lastAction = 'BB';
  
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;
  
  broadcastGameState(room);
  
  io.to(room.id).emit('gameMessage', {
    type: 'roundStart',
    message: `🃏 第 ${game.round} 局开始！小盲：${room.players[game.sbIndex].name}，大盲：${room.players[game.bbIndex].name}`
  });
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
      started: room.game.started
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

  // 3秒后自动开始下一轮
  setTimeout(() => {
    if (room.players.length >= 2) {
      startNewRound(room);
    } else {
      room.game.status = 'waiting';
      room.game.started = false;
      broadcastGameState(room);
      io.to(room.id).emit('gameMessage', {
        type: 'info',
        message: '⚠️ 玩家不足，等待更多玩家加入...'
      });
    }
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
            allIn: false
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
  
  room.players.forEach(p => {
    p.currentBet = 0;
    if (!p.folded && !p.allIn) p.lastAction = '';
  });
  game.currentBet = 0;
  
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
  
  game.currentPlayerIndex = (game.bbIndex + 1) % room.players.length;
  
  let loopCount = 0;
  while ((room.players[game.currentPlayerIndex].folded || 
          room.players[game.currentPlayerIndex].allIn) && 
         loopCount < room.players.length) {
    game.currentPlayerIndex = (game.currentPlayerIndex + 1) % room.players.length;
    loopCount++;
  }
  
  broadcastGameState(room);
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
      lastAction: ''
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
      message: `🏠 ${playerName} 创建了房间 ${roomId}，等待其他玩家加入（2 人自动开始）`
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
    
    const userInfo = {
      id: socket.id,
      name: playerName,
      chips: actualRole === 'player' ? 1000 : 0,
      hand: [],
      currentBet: 0,
      folded: false,
      allIn: false
    };
    
    if (actualRole === 'player') {
      room.players.push(userInfo);
      players.set(socket.id, { ...userInfo, roomId: room.id, role: 'player', isHost: false });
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
      isHost: false,
      hand: playerHand
    });
    
    broadcastGameState(room);
    
    io.to(roomId).emit('gameMessage', {
      type: 'playerJoin',
      message: `${actualRole === 'player' ? '🎮' : '👁️'} ${playerName} 加入了房间`
    });
    
    // 自动开始检查
    if (actualRole === 'player' && room.players.length >= 2 && !room.game.started) {
      console.log(`🎮 玩家达到 2 人，自动开始游戏！`);
      setTimeout(() => {
        startNewRound(room);
      }, 500);
    }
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
        if (game.currentBet > room.players[playerIndex].currentBet) return;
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
      case 'allin':
        const allinAmount = room.players[playerIndex].chips;
        placeBet(room, playerIndex, allinAmount);
        game.currentBet = Math.max(game.currentBet, room.players[playerIndex].currentBet);
        room.players[playerIndex].lastAction = '全押';
        break;
    }
    
    let nextIndex = (playerIndex + 1) % room.players.length;
    let loopCount = 0;
    while ((room.players[nextIndex].folded || room.players[nextIndex].allIn) && loopCount < room.players.length) {
      nextIndex = (nextIndex + 1) % room.players.length;
      loopCount++;
    }
    
    game.currentPlayerIndex = nextIndex;
    
    const remaining = room.players.filter(p => !p.folded);
    if (remaining.length === 1) {
      endRound(room);
      return;
    }
    
    const activePlayers = room.players.filter(p => !p.folded && !p.allIn);
    const allCalled = room.players.every(p => 
      p.folded || p.allIn || p.currentBet === game.currentBet
    );
    
    if (allCalled) {
      advanceGameStage(room);
    }
    
    broadcastGameState(room);
  });
  
  // 聊天消息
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
  console.log(`📝 2 人自动开始游戏`);
});
