(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  function boot() {
    VH.app = new VH.PokerAppController();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
