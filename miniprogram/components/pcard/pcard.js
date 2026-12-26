Component({
  properties: {
    card: { type: Object, value: { s: 0, r: 2, id: 0 } },
    level: { type: Number, value: 2 },
    selected: { type: Boolean, value: false },
    small: { type: Boolean, value: false },
    dim: { type: Boolean, value: false },
    style: { type: String, value: '' }
  },
  data: { rankText: '', suitChar: '', red: false, isWild: false, isLevel: false },
  observers: {
    'card, level': function (card, level) {
      if (!card) return;
      var C = require('../../core/cards.js');
      this.setData({
        rankText: C.RANK_CN[card.r] || '',
        suitChar: card.r >= 15 ? '王' : C.SUIT_CHAR[card.s],
        red: card.s === 1 || card.s === 3,
        isWild: C.isWild(card, level),
        isLevel: card.r === level && card.r <= 14
      });
    }
  },
  methods: {
    onTap: function () { this.triggerEvent('tap', { card: this.data.card }); }
  }
});
