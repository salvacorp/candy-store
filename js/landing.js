// Candy Store — landing "Caramelo": scroll transitions.
// Content is fully visible without this script; it only adds motion.
(function () {
  var doc = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

  // Sticky nav gets a border once the page scrolls.
  var nav = document.querySelector(".nav");

  // Reveal on enter (fade + rise), once per element.
  var reveals = document.querySelectorAll(".rv");
  if ("IntersectionObserver" in window && !reduce.matches) {
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        });
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 }
    );
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add("is-in"); });
  }

  // Scroll-linked effects. Each one only writes a 0..1 custom property; the CSS
  // decides what it looks like, and falls back to the resting state without it.
  var hero = document.querySelector(".hero");
  var win = document.querySelector(".window");
  var statement = document.querySelector(".statement");
  var pin = document.querySelector(".statement__pin");
  var lines = document.querySelectorAll(".statement .line");
  var body = document.querySelector(".statement .body");
  var clash = document.querySelector(".clash");
  var features = Array.prototype.slice.call(document.querySelectorAll(".feature"));
  var copies = features.map(function (f) { return f.querySelector(".feature__copy"); });
  var timeline = document.querySelector(".timeline");
  var dots = features.map(function (f) { return f.querySelector(".feature__dot"); });
  var closing = document.querySelector(".closing");
  var ticking = false;

  // Statement timeline, as [start, end] fractions of the pinned distance.
  // Negative starts run while the scene is still sliding into place.
  var LINES = [[-0.15, 0.05], [0.18, 0.36], [0.46, 0.6]];
  var CARD_A = [-0.05, 0.12];
  var CARD_B = [0.18, 0.44];
  var HIT = [0.46, 0.58];
  var BODY = [0.66, 0.8];

  function clamp(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function range(v, r) { return clamp((v - r[0]) / (r[1] - r[0])); }
  function set(el, name, v) { if (el) el.style.setProperty(name, v.toFixed(3)); }

  function update() {
    ticking = false;
    var vh = window.innerHeight || doc.clientHeight;
    var y = window.scrollY;
    if (nav) nav.classList.toggle("is-scrolled", y > 8);
    if (reduce.matches) return;

    // Read everything first, then write, to avoid layout thrashing.
    var heroH = hero ? hero.offsetHeight : 1;
    var winTop = win ? win.parentNode.getBoundingClientRect().top : 0;
    var st = statement ? statement.getBoundingClientRect() : null;
    var travel = st ? st.height - pin.offsetHeight : 0;
    var pinned = pin && getComputedStyle(pin).position === "sticky";
    var closeTop = closing ? closing.getBoundingClientRect().top : 0;
    // Reading line: where the pinned card is centered, or a bit lower when stacked.
    var focus = features[0] && getComputedStyle(features[0]).display === "contents" ? vh / 2 + 30 : vh * 0.6;
    var tl = timeline ? timeline.getBoundingClientRect() : null;
    var reached = dots.map(function (el) {
      var r = el.getBoundingClientRect();
      return r.top + r.height / 2 <= focus + 1;
    });
    var active = 0;
    var best = Infinity;
    copies.forEach(function (el, i) {
      var r = el.getBoundingClientRect();
      var d = Math.abs(r.top + r.height / 2 - focus);
      if (d < best) { best = d; active = i; }
    });

    set(hero, "--out", range(y / heroH, [0.5, 1]));
    set(win, "--p", clamp((vh - winTop) / (vh * 0.75)));

    // Short viewports skip the pin: show the finished scene.
    var s = pinned && travel > 0 ? -st.top / travel : 1;
    lines.forEach(function (line, i) { set(line, "--lit", range(s, LINES[i])); });
    set(body, "--lit", range(s, BODY));
    set(clash, "--a", range(s, CARD_A));
    set(clash, "--b", range(s, CARD_B));
    set(clash, "--hit", range(s, HIT));

    features.forEach(function (f, i) {
      f.classList.toggle("is-active", i === active);
      f.classList.toggle("is-past", i < active);
      f.classList.toggle("is-reached", reached[i]);
    });
    if (tl) set(timeline, "--t", clamp((focus - tl.top) / tl.height));

    set(closing, "--c", clamp((vh - closeTop) / (vh * 0.8)));
  }

  function onScroll() {
    if (!ticking) {
      ticking = true;
      window.requestAnimationFrame(update);
    }
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  update();
})();
