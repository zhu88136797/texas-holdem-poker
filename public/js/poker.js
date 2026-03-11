// 扑克牌工具函数

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

// 创建扑克牌元素
function createCardElement(card, hidden = false) {
  const div = document.createElement('div');
  
  if (hidden || !card) {
    div.className = 'card hidden';
    div.textContent = '';
  } else {
    const isRed = card.suit === '♥' || card.suit === '♦';
    div.className = 'card' + (isRed ? ' red' : ' black');
    div.textContent = card.rank + card.suit;
    div.title = card.rank + card.suit;
  }
  
  return div;
}

// 获取牌面值
function getCardValue(rank) {
  return RANKS.indexOf(rank);
}

// 手牌评估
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

// 导出全局函数
window.createCardElement = createCardElement;
window.evaluateHand = evaluateHand;
window.SUITS = SUITS;
window.RANKS = RANKS;
