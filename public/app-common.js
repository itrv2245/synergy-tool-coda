// Synergy Tool Coda - helper lingua IT/EN (auto da browser, con interruttore manuale)
(function(){
  'use strict';
  var KEY = 'coda_lang';
  var cbs = [];
  var cur = 'it';

  function detect(){
    var saved = localStorage.getItem(KEY);
    if (saved === 'it' || saved === 'en') return saved;
    var n = (navigator.language || navigator.userLanguage || 'it').toLowerCase();
    return n.indexOf('it') === 0 ? 'it' : 'en';
  }
  function set(l, save){
    cur = (l === 'en') ? 'en' : 'it';
    document.documentElement.setAttribute('data-lang', cur);
    document.documentElement.setAttribute('lang', cur);
    if (save) localStorage.setItem(KEY, cur);
    if (sw) [].forEach.call(sw.querySelectorAll('button'), function(b){
      b.classList.toggle('on', b.getAttribute('data-l') === cur);
    });
    for (var i=0;i<cbs.length;i++) try{ cbs[i](cur); }catch(e){}
  }
  var sw = null;
  window.STLang = {
    init: function(switchEl){
      sw = switchEl || null;
      if (sw) [].forEach.call(sw.querySelectorAll('button'), function(b){
        b.addEventListener('click', function(){ set(b.getAttribute('data-l'), true); });
      });
      set(detect(), false);
      return cur;
    },
    onChange: function(cb){ if (typeof cb === 'function') cbs.push(cb); },
    get: function(){ return cur; }
  };
})();
