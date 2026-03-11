let socket;
let playerId;
let playerRole;
let currentRoom;
let myHand = [];
let myChips = 1000;
let isMyTurn = false;
let isHost = false;
let hasJoined = false;
let targetRoomId = null;
let targetPlayerName = null;

document.addEventListener('DOMContentLoaded', () => {
  console.log('🎮 页面加载完成');
  initRoleSelection();
  initChatInput();
});

function initRoleSelection() {
  document.querySelectorAll('.role-card').forEach(card => {
    card.addEventListener('click', function() {
      document.querySelectorAll('.role-card').forEach(c => c.classList.remove('active'));
      this.classList.add('active');
      const radio = this.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    });
  });
}

function initChatInput() {
  const chatInput = document.getElementById('chatInput');
  if (chatInput) {
    chatInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') sendChat();
    });
  }
}

function createOrJoinRoom() {
  console.log('🔘 点击创建/加入房间');
  
  const playerName = document.getElementById('playerName').value.trim();
  const roomId = document.getElementById('roomId').value.trim();
  const role = document.querySelector('input[name="role"]:checked')?.value || 'player';
  
  if (!playerName) { showToast('请输入昵称', 'error'); return; }
  if (!roomId) { showToast('请输入房间号', 'error'); return; }
  if (hasJoined) { showToast('正在加入中', 'info'); return; }
  
  hasJoined = true;
  targetRoomId = roomId;
  targetPlayerName = playerName;
  
  socket = io();
  
  socket.on('connect', () => {
    console.log('✅ 已连接:', socket.id);
    if (role === 'player') {
      socket.emit('createRoom', { roomId, playerName });
    } else {
      socket.emit('joinRoom', { roomId, playerName, role });
    }
  });
  
  socket.on('roomExists', (data) => {
    console.log('📋 房间已存在，加入');
    setTimeout(() => {
      socket.emit('joinRoom', { roomId: targetRoomId, playerName: targetPlayerName, role: 'player' });
    }, 200);
  });
  
  socket.on('joined', (data) => {
    console.log('✅ 加入成功:', data);
    console.log('🃏 我的手牌:', data.hand);
    
    playerId = data.playerId;
    playerRole = data.role;
    currentRoom = data.roomId;
    isHost = data.isHost;
    myHand = data.hand || [];
    
    document.getElementById('loginScreen').classList.remove('active');
    document.getElementById('gameScreen').classList.add('active');
    document.getElementById('displayRoomId').textContent = currentRoom;
    
    console.log('🖼️ 界面切换，玩家角色:', playerRole, '手牌数:', myHand.length);
    
    if (playerRole === 'player') {
      document.getElementById('myHandContainer').style.display = 'block';
      if (myHand.length > 0) {
        console.log('🃏 渲染我的手牌:', myHand);
        renderMyHand(myHand);
      }
    } else {
      document.getElementById('myHandContainer').style.display = 'none';
    }
    
    if (isHost) {
      document.getElementById('hostControls').style.display = 'flex';
    }
  });
  
  socket.on('dealHand', (data) => {
    console.log('🃏 收到我的手牌:', data.hand);
    myHand = data.hand || [];
    if (myHand.length > 0) {
      renderMyHand(myHand);
    }
  });
  
  socket.on('gameState', (state) => {
    console.log('📊 收到游戏状态');
    updateGameState(state);
  });
  
  socket.on('chatMessage', (data) => {
    addChatMessage(data);
    showDanmaku(data);
  });
  
  socket.on('roundEnd', (data) => {
    showRoundEnd(data);
  });
  
  socket.on('gameMessage', (data) => {
    showGameMessage(data.message, data.type);
  });
  
  socket.on('error', (data) => {
    showToast(data.message, 'error');
    hasJoined = false;
  });
  
  socket.on('disconnect', () => {
    showToast('连接断开', 'error');
    hasJoined = false;
  });
}

function updateGameState(state) {
  document.getElementById('displayMaxPlayers').textContent = state.maxPlayers;
  document.getElementById('displayPlayerCount').textContent = state.players.length;
  document.getElementById('spectatorCount').textContent = state.spectators.length;
  document.getElementById('queueCount').textContent = state.spectatorQueue?.length || 0;
  document.getElementById('potAmount').textContent = state.game.pot;
  document.getElementById('displayRound').textContent = state.game.round;
  document.getElementById('blindsInfo').textContent = `SB:${state.game.blinds.small} BB:${state.game.blinds.big}`;
  
  const statusMap = {
    'waiting': '⏳ 等待中',
    'preflop': '🃏 翻牌前',
    'flop': '📋 翻牌圈',
    'turn': '🔄 转牌圈',
    'river': '🌊 河牌圈',
    'showdown': '🏆 摊牌'
  };
  document.getElementById('gameStatus').textContent = statusMap[state.game.status] || state.game.status;
  
  const communityDiv = document.getElementById('communityCards');
  communityDiv.innerHTML = '';
  if (!state.game.communityCards || state.game.communityCards.length === 0) {
    communityDiv.innerHTML = '<div class="card hidden"></div>';
  } else {
    state.game.communityCards.forEach(card => {
      communityDiv.appendChild(createCardElement(card));
    });
  }
  
  const playerList = document.getElementById('playerList');
  playerList.innerHTML = '';
  if (state.players) {
    state.players.forEach((p, index) => {
      const div = document.createElement('div');
      div.className = `player-item ${p.isCurrentTurn ? 'current' : ''} ${p.folded ? 'folded' : ''}`;
      div.innerHTML = `
        <div class="player-name">
          ${p.isDealer ? '👑' : ''}
          ${p.isSB ? '🅰️' : ''}
          ${p.isBB ? '🅱️' : ''}
          ${escapeHtml(p.name)}
          ${p.lastAction ? `<span class="last-action">${p.lastAction}</span>` : ''}
        </div>
        <span class="player-chips">${p.chips}</span>
      `;
      playerList.appendChild(div);
    });
  }

  const spectatorList = document.getElementById('spectatorList');
  spectatorList.innerHTML = '';
  if (state.spectators) {
    state.spectators.forEach((s) => {
      const div = document.createElement('div');
      div.className = 'spectator-item';
      div.textContent = escapeHtml(s.name);
      spectatorList.appendChild(div);
    });
  }

  const queueList = document.getElementById('queueList');
  queueList.innerHTML = '';
  if (state.spectatorQueue) {
    state.spectatorQueue.forEach((q) => {
      const div = document.createElement('div');
      div.className = 'queue-item';
      div.textContent = escapeHtml(q.name);
      queueList.appendChild(div);
    });
  }

  renderSeats(state);
  updateActions(state);
  
  if (isHost) {
    document.getElementById('hostControls').style.display = 'flex';
    document.getElementById('hostMaxPlayers').value = state.maxPlayers;
  }
}

function renderSeats(state) {
  const seatsDiv = document.getElementById('seats');
  seatsDiv.innerHTML = '';
  
  if (!state.players || state.players.length === 0) return;
  
  const totalSeats = Math.max(6, state.players.length);
  const radius = 240;
  const centerX = 350;
  const centerY = 250;
  
  state.players.forEach((player, index) => {
    const angle = (index / totalSeats) * 2 * Math.PI - Math.PI / 2;
    const x = centerX + radius * Math.cos(angle) - 40;
    const y = centerY + radius * Math.sin(angle) - 40;
    
    const div = document.createElement('div');
    div.className = `seat ${index === state.game.dealerIndex ? 'dealer' : ''} 
                     ${index === state.game.sbIndex ? 'sb' : ''} 
                     ${index === state.game.bbIndex ? 'bb' : ''} 
                     ${index === state.game.currentPlayerIndex ? 'current' : ''}`;
    div.style.left = `${x}px`;
    div.style.top = `${y}px`;
    
    div.innerHTML = `
      <div class="seat-info">
        <div class="seat-name">${escapeHtml(player.name)}</div>
        <div class="seat-chips">${player.chips}</div>
        ${player.folded ? '<div class="seat-status">弃牌</div>' : ''}
      </div>
    `;
    seatsDiv.appendChild(div);
  });
}

function renderMyHand(hand) {
  const myHandDiv = document.getElementById('myHand');
  if (!myHandDiv) {
    console.error('❌ myHand 元素未找到');
    return;
  }
  
  myHandDiv.innerHTML = '';
  
  if (!hand || hand.length === 0) {
    console.log('⚠️ 没有手牌可渲染');
    myHandDiv.innerHTML = '<div class="card hidden"></div><div class="card hidden"></div>';
    return;
  }
  
  console.log('🃏 渲染手牌:', hand);
  
  hand.forEach((card, index) => {
    const cardEl = createCardElement(card);
    console.log(`📇 卡牌 ${index + 1}:`, card, '元素:', cardEl.className, '文本:', cardEl.textContent);
    myHandDiv.appendChild(cardEl);
  });
  
  console.log('✅ 手牌渲染完成，共', hand.length, '张');
}

function updateActions(state) {
  const actionsDiv = document.getElementById('actions');
  if (!actionsDiv) return;

  const buttons = actionsDiv.querySelectorAll('button');
  const turnIndicator = document.getElementById('turnIndicator');
  const spectatorHint = document.getElementById('spectatorHint');

  if (playerRole !== 'player') {
    buttons.forEach(btn => btn.disabled = true);
    if (turnIndicator) turnIndicator.style.display = 'none';
    if (spectatorHint) spectatorHint.style.display = 'inline-block';
    return;
  }

  if (spectatorHint) spectatorHint.style.display = 'none';
  
  const me = state.players?.find(p => p.id === playerId);
  if (!me) {
    buttons.forEach(btn => btn.disabled = true);
    if (turnIndicator) turnIndicator.style.display = 'none';
    return;
  }
  
  document.getElementById('myChips').textContent = me.chips;
  document.getElementById('myBet').textContent = me.currentBet;
  
  // 如果已弃牌，禁止所有操作
  if (me.folded) {
    buttons.forEach(btn => btn.disabled = true);
    if (turnIndicator) turnIndicator.style.display = 'none';
    return;
  }
  
  isMyTurn = me.isCurrentTurn;
  
  if (isMyTurn && state.game.started) {
    const canCheck = state.game.currentBet <= me.currentBet;
    
    // 全押时只允许过牌，禁止其他操作
    if (me.allIn) {
      buttons.forEach(btn => btn.disabled = true);
      document.getElementById('btnCheck').disabled = !canCheck;
      document.getElementById('btnCheck').style.display = canCheck ? 'flex' : 'none';
      document.getElementById('btnCall').style.display = 'none';
      if (turnIndicator) turnIndicator.style.display = 'block';
      return;
    }
    
    buttons.forEach(btn => btn.disabled = false);
    if (turnIndicator) turnIndicator.style.display = 'block';
    
    document.getElementById('btnCheck').style.display = canCheck ? 'flex' : 'none';
    document.getElementById('btnCall').style.display = canCheck ? 'none' : 'flex';
  } else {
    buttons.forEach(btn => btn.disabled = true);
    if (turnIndicator) turnIndicator.style.display = 'none';
  }
}

function startGame() {
  if (socket && currentRoom && isHost) {
    socket.emit('startGame', { roomId: currentRoom });
  }
}

function updateMaxPlayers() {
  if (socket && currentRoom && isHost) {
    const maxPlayers = document.getElementById('hostMaxPlayers').value;
    socket.emit('updateMaxPlayers', { roomId: currentRoom, maxPlayers });
  }
}

function joinQueue() {
  if (socket && currentRoom) socket.emit('joinQueue', { roomId: currentRoom });
}

function leaveQueue() {
  if (socket && currentRoom) socket.emit('leaveQueue', { roomId: currentRoom });
}

function playerAction(action) {
  if (!socket || !currentRoom || !isMyTurn) return;
  
  let amount = 0;
  if (action === 'raise') {
    const raiseAmount = prompt('输入加注金额 (最小 40):', '40');
    if (!raiseAmount) return;
    amount = parseInt(raiseAmount);
    if (isNaN(amount) || amount < 40) { showToast('加注至少 40', 'error'); return; }
  }
  
  socket.emit('playerAction', { roomId: currentRoom, action, amount });
}

function sendChat() {
  const input = document.getElementById('chatInput');
  const message = input?.value.trim();
  if (!message || !socket || !currentRoom) return;
  socket.emit('chatMessage', { roomId: currentRoom, message });
  input.value = '';
}

function addChatMessage(data) {
  const chatDiv = document.getElementById('chatMessages');
  if (!chatDiv) return;
  const div = document.createElement('div');
  div.className = `chat-message ${data.system ? 'system' : ''}`;
  div.innerHTML = `<span class="name">${escapeHtml(data.name)}:</span> <span class="message">${escapeHtml(data.message)}</span>`;
  chatDiv.appendChild(div);
  chatDiv.scrollTop = chatDiv.scrollHeight;
}

function showDanmaku(data) {
  if (data.system) return;
  const danmakuDiv = document.getElementById('danmaku');
  if (!danmakuDiv) return;
  const div = document.createElement('div');
  div.className = 'danmaku-item';
  div.textContent = `${data.name}: ${data.message}`;
  div.style.top = `${Math.random() * 60 + 20}%`;
  danmakuDiv.appendChild(div);
  setTimeout(() => div.remove(), 8000);
}

function showGameMessage(message, type = 'info') {
  const container = document.getElementById('gameMessages');
  if (!container) return;
  const div = document.createElement('div');
  div.className = `game-message type-${type}`;
  div.textContent = message;
  container.appendChild(div);
  setTimeout(() => div.remove(), 4000);
}

function showRoundEnd(data) {
  const winners = data.winners.map(w => `${w.name} (${w.handType})`).join('、');
  showGameMessage(`🏆 赢家：${winners}，赢得 ${data.winAmount} 筹码！`, 'roundEnd');
}

function toggleRules() {
  const modal = document.getElementById('gameRulesModal');
  if (modal) modal.classList.toggle('active');
}

function toggleChat() {
  const sidebar = document.getElementById('rightSidebar');
  if (sidebar) sidebar.classList.toggle('collapsed');
}

function leaveGame() {
  if (confirm('确定离开吗？')) {
    if (socket) { socket.emit('leaveRoom', { roomId: currentRoom }); socket.disconnect(); }
    location.reload();
  }
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.textContent = message;
  toast.style.cssText = `
    position:fixed;top:80px;left:50%;transform:translateX(-50%);
    background:${type==='error'?'#d63031':type==='success'?'#00b894':'#0984e3'};
    color:white;padding:12px 24px;border-radius:8px;font-weight:600;z-index:3000;
  `;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2500);
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
