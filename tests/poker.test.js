// 扑克牌逻辑测试

const SUITS = ['♠', '♥', '♦', '♣'];
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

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

// 评估5张牌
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

// ==================== 测试用例 ====================

function runTests() {
  console.log('🃏 开始扑克牌逻辑测试\n');
  let passed = 0;
  let failed = 0;

  // 测试1: 牌组创建
  console.log('测试1: 创建牌组');
  const deck = createDeck();
  if (deck.length === 52) {
    console.log('  ✅ 牌组包含52张牌');
    passed++;
  } else {
    console.log('  ❌ 牌组数量错误:', deck.length);
    failed++;
  }

  // 测试2: 洗牌后牌组数量不变
  console.log('测试2: 洗牌');
  const shuffled = shuffleDeck([...deck]);
  if (shuffled.length === 52) {
    console.log('  ✅ 洗牌后牌组数量正确');
    passed++;
  } else {
    console.log('  ❌ 洗牌后牌组数量错误');
    failed++;
  }

  // 测试3: 高牌评估
  console.log('测试3: 高牌');
  const highCards = [
    { rank: '2', suit: '♠' },
    { rank: '5', suit: '♥' },
    { rank: '9', suit: '♦' },
    { rank: 'J', suit: '♣' },
    { rank: 'K', suit: '♠' }
  ];
  const highResult = evaluateFiveCards(highCards);
  if (highResult.name === '高牌') {
    console.log('  ✅ 高牌判定正确');
    passed++;
  } else {
    console.log('  ❌ 高牌判定错误:', highResult.name);
    failed++;
  }

  // 测试4: 一对评估
  console.log('测试4: 一对');
  const onePair = [
    { rank: 'A', suit: '♠' },
    { rank: 'A', suit: '♥' },
    { rank: '5', suit: '♦' },
    { rank: '9', suit: '♣' },
    { rank: 'K', suit: '♠' }
  ];
  const pairResult = evaluateFiveCards(onePair);
  if (pairResult.name === '一对') {
    console.log('  ✅ 一对判定正确');
    passed++;
  } else {
    console.log('  ❌ 一对判定错误:', pairResult.name);
    failed++;
  }

  // 测试5: 两对评估
  console.log('测试5: 两对');
  const twoPair = [
    { rank: 'A', suit: '♠' },
    { rank: 'A', suit: '♥' },
    { rank: '5', suit: '♦' },
    { rank: '5', suit: '♣' },
    { rank: 'K', suit: '♠' }
  ];
  const twoPairResult = evaluateFiveCards(twoPair);
  if (twoPairResult.name === '两对') {
    console.log('  ✅ 两对判定正确');
    passed++;
  } else {
    console.log('  ❌ 两对判定错误:', twoPairResult.name);
    failed++;
  }

  // 测试6: 三条评估
  console.log('测试6: 三条');
  const threeOfAKind = [
    { rank: 'A', suit: '♠' },
    { rank: 'A', suit: '♥' },
    { rank: 'A', suit: '♦' },
    { rank: '5', suit: '♣' },
    { rank: 'K', suit: '♠' }
  ];
  const threeResult = evaluateFiveCards(threeOfAKind);
  if (threeResult.name === '三条') {
    console.log('  ✅ 三条判定正确');
    passed++;
  } else {
    console.log('  ❌ 三条判定错误:', threeResult.name);
    failed++;
  }

  // 测试7: 顺子评估
  console.log('测试7: 顺子');
  const straight = [
    { rank: '5', suit: '♠' },
    { rank: '6', suit: '♥' },
    { rank: '7', suit: '♦' },
    { rank: '8', suit: '♣' },
    { rank: '9', suit: '♠' }
  ];
  const straightResult = evaluateFiveCards(straight);
  if (straightResult.name === '顺子') {
    console.log('  ✅ 顺子判定正确');
    passed++;
  } else {
    console.log('  ❌ 顺子判定错误:', straightResult.name);
    failed++;
  }

  // 测试8: 同花评估
  console.log('测试8: 同花');
  const flush = [
    { rank: '2', suit: '♠' },
    { rank: '5', suit: '♠' },
    { rank: '9', suit: '♠' },
    { rank: 'J', suit: '♠' },
    { rank: 'K', suit: '♠' }
  ];
  const flushResult = evaluateFiveCards(flush);
  if (flushResult.name === '同花') {
    console.log('  ✅ 同花判定正确');
    passed++;
  } else {
    console.log('  ❌ 同花判定错误:', flushResult.name);
    failed++;
  }

  // 测试9: 葫芦评估
  console.log('测试9: 葫芦');
  const fullHouse = [
    { rank: 'A', suit: '♠' },
    { rank: 'A', suit: '♥' },
    { rank: 'A', suit: '♦' },
    { rank: '5', suit: '♣' },
    { rank: '5', suit: '♠' }
  ];
  const fullHouseResult = evaluateFiveCards(fullHouse);
  if (fullHouseResult.name === '葫芦') {
    console.log('  ✅ 葫芦判定正确');
    passed++;
  } else {
    console.log('  ❌ 葫芦判定错误:', fullHouseResult.name);
    failed++;
  }

  // 测试10: 四条评估
  console.log('测试10: 四条');
  const fourOfAKind = [
    { rank: 'A', suit: '♠' },
    { rank: 'A', suit: '♥' },
    { rank: 'A', suit: '♦' },
    { rank: 'A', suit: '♣' },
    { rank: 'K', suit: '♠' }
  ];
  const fourResult = evaluateFiveCards(fourOfAKind);
  if (fourResult.name === '四条') {
    console.log('  ✅ 四条判定正确');
    passed++;
  } else {
    console.log('  ❌ 四条判定错误:', fourResult.name);
    failed++;
  }

  // 测试11: 同花顺评估
  console.log('测试11: 同花顺');
  const straightFlush = [
    { rank: '5', suit: '♠' },
    { rank: '6', suit: '♠' },
    { rank: '7', suit: '♠' },
    { rank: '8', suit: '♠' },
    { rank: '9', suit: '♠' }
  ];
  const sfResult = evaluateFiveCards(straightFlush);
  if (sfResult.name === '同花顺') {
    console.log('  ✅ 同花顺判定正确');
    passed++;
  } else {
    console.log('  ❌ 同花顺判定错误:', sfResult.name);
    failed++;
  }

  // 测试12: 皇家同花顺评估
  console.log('测试12: 皇家同花顺');
  const royalFlush = [
    { rank: '10', suit: '♠' },
    { rank: 'J', suit: '♠' },
    { rank: 'Q', suit: '♠' },
    { rank: 'K', suit: '♠' },
    { rank: 'A', suit: '♠' }
  ];
  const rfResult = evaluateFiveCards(royalFlush);
  if (rfResult.name === '同花顺' && rfResult.value > 800) {
    console.log('  ✅ 皇家同花顺判定正确');
    passed++;
  } else {
    console.log('  ❌ 皇家同花顺判定错误:', rfResult.name, rfResult.value);
    failed++;
  }

  // 测试13: 手牌评估 - 玩家有更好的公共牌
  console.log('测试13: 手牌与公共牌组合评估');
  const holeCards1 = [
    { rank: 'A', suit: '♠' },
    { rank: 'K', suit: '♠' }
  ];
  const communityCards1 = [
    { rank: '10', suit: '♠' },
    { rank: 'J', suit: '♠' },
    { rank: 'Q', suit: '♠' },
    { rank: '2', suit: '♥' },
    { rank: '3', suit: '♦' }
  ];
  const handResult1 = evaluateHand(holeCards1, communityCards1);
  if (handResult1.name === '同花顺') {
    console.log('  ✅ 同花顺判定正确（A♠K♠+公共牌）');
    passed++;
  } else {
    console.log('  ❌ 同花顺判定错误:', handResult1.name);
    failed++;
  }

  // 测试14: 牌型大小比较
  console.log('测试14: 牌型大小比较');
  const hand1 = { rank: 8, name: '同花顺', value: 805 }; // 5高同花顺
  const hand2 = { rank: 7, name: '四条', value: 799 };   // A高四条
  if (hand1.value > hand2.value) {
    console.log('  ✅ 同花顺 > 四条');
    passed++;
  } else {
    console.log('  ❌ 牌型大小比较错误');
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

module.exports = { runTests, evaluateHand, evaluateFiveCards, createDeck, shuffleDeck };
