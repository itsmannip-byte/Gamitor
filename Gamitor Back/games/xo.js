/* Gamitor XO backend engine — isolated game adapter. */
const LINES = Object.freeze([
  [0,1,2], [3,4,5], [6,7,8],
  [0,3,6], [1,4,7], [2,5,8],
  [0,4,8], [2,4,6]
]);

export const XoGame = Object.freeze({
  max: 2,
  init() {
    return { b: Array(9).fill(''), turn: Math.random() < 0.5 ? 0 : 1, w: null };
  },
  view(state) {
    return state;
  },
  move(state, seat, move) {
    if (!Number.isInteger(seat) || seat < 0 || seat > 1) return 'بازیکن معتبر نیست';
    if (!state || !Array.isArray(state.b) || state.b.length !== 9) return 'وضعیت بازی معتبر نیست';
    if (state.w !== null) return 'بازی تموم شده';
    if (state.turn !== seat) return 'نوبت تو نیست';
    const index = move && move.i;
    if (!Number.isInteger(index) || index < 0 || index > 8 || state.b[index]) return 'این خونه معتبر نیست';
    state.b[index] = seat === 0 ? 'X' : 'O';
    if (LINES.some(line => line.every(cell => state.b[cell] === state.b[index]))) state.w = seat;
    else if (!state.b.includes('')) state.w = 'draw';
    else state.turn = 1 - seat;
  }
});
