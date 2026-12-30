/* Builds the page from window.DEMO (content.js). No network: the page is opened from a folder. The interactive
   viewer draws with viewer.js and reads its data with viewer_decoder.js, both loaded before this file. */
(function () {
  "use strict";
  const DEMO = window.DEMO;
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* A mouse with the part that does the action filled in: the viewer's legend. */
  const MOUSE = {
    left: '<path d="M1 10h14M8 1v9"/><path class="is-used" d="M8 1.7V10H1.7V8A6.3 6.3 0 0 1 8 1.7Z"/>',
    right: '<path d="M1 10h14M8 1v9"/><path class="is-used" d="M8 1.7V10h6.3V8A6.3 6.3 0 0 0 8 1.7Z"/>',
    wheel: '<rect class="is-used" x="6" y="4.5" width="4" height="7.5" rx="2"/>',
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* A reserved box for one video. Until the file loads (or if it is missing) the box names the file it expects. */
  function makeSlot(aspect, size) {
    const box = el("div", "slot");
    box.style.aspectRatio = aspect;
    const note = el("div", "slot__note");
    const path = el("code", "slot__path");
    note.append(el("span", "slot__state", "Video not added yet"), path, el("span", "slot__size", size || ""));
    const video = el("video", "slot__video");
    video.muted = true; video.loop = true; video.playsInline = true; video.preload = "metadata";
    video.dataset.autoplay = "";
    video.addEventListener("loadeddata", () => box.classList.add("is-loaded"));
    video.addEventListener("error", () => box.classList.remove("is-loaded"));
    box.append(note, video);
    return {
      box, video,
      load(src, rate = 1) {
        box.classList.remove("is-loaded");
        path.textContent = src;
        delete video.dataset.held;                                 // a pause by hand ends with the clip it was made on
        video.defaultPlaybackRate = rate;                          // a new source starts at the default rate
        video.src = src;
        if (video.dataset.visible === "1") video.play().catch(() => {});
      },
    };
  }

  /* The header strip over a composited video: optional group row, then one cell per panel column. */
  function makeLabels(section) {
    const wrap = el("div", "labels");
    const row = (cells, className) => {
      const line = el("div", "labels__row " + className);
      line.style.gridTemplateColumns = cells.map((c) => (c.span || 1) + "fr").join(" ");
      cells.forEach((c) => {
        const cell = el("span", "labels__cell" + (c.ours ? " is-ours" : ""));
        cell.append(el("span", "labels__text", c.label));
        line.append(cell);
      });
      wrap.append(line);
    };
    if (section.groups) row(section.groups, "labels__row--groups");
    row(section.columns, "labels__row--columns");
    return wrap;
  }

  function makeRowTags(rows) {
    const tags = el("div", "row-tags");
    rows.forEach((r) => tags.append(el("span", "row-tags__tag", r)));
    return tags;
  }

  /* What the method is given, shown above its results: the static mesh (a still picture) and the text. A generated
     clip does not start in the input pose, so the mesh has to be shown on its own. A section that shows the mesh
     in several forms passes one label per picture; they are joined by "or". `side` is free for the caller. */
  function makeInputs(labels = ["Static Mesh"]) {
    const node = el("div", "inputs");
    const meshes = labels.map((label, k) => {
      if (k > 0) node.append(el("span", "inputs__plus inputs__plus--or", "or"));   // the same mesh in another form
      const mesh = el("figure", "inputs__mesh");
      const thumb = el("div", "inputs__thumb");
      const path = el("code", "inputs__path");
      const image = el("img");
      image.alt = label;
      image.addEventListener("load", () => thumb.classList.add("is-loaded"));
      image.addEventListener("error", () => thumb.classList.remove("is-loaded"));
      thumb.append(path, image);
      mesh.append(el("figcaption", "inputs__label", label), thumb);
      node.append(mesh);
      return { thumb, path, image };
    });
    const text = el("div", "inputs__text");
    const label = el("span", "inputs__label");
    const prompt = el("p", "inputs__prompt");
    text.append(label, prompt);
    const side = el("div", "inputs__side");
    node.append(el("span", "inputs__plus", "+"), text, side);
    function setPrompt(value, counter) {
      if (value) value = value[0].toUpperCase() + value.slice(1);    // the sheets write some prompts as bare commands
      prompt.textContent = value ? "\u201C" + value + "\u201D" : "";
      prompt.title = value || "";
      label.textContent = "Text Prompt" + (counter ? " " + counter : "");
    }
    return {
      node, side, setPrompt,
      show(item) {
        const sources = [].concat(item.input || []);               // one picture, or one per label
        meshes.forEach(({ thumb, path, image }, k) => {
          thumb.classList.remove("is-loaded");
          path.textContent = sources[k] || "";
          if (sources[k]) image.src = sources[k]; else image.removeAttribute("src");
        });
        setPrompt(item.prompt);
      },
    };
  }

  /* Numbered buttons, one per example; more than five go in two rows. */
  function makeTabs(count, onPick) {
    const node = el("div", "tabs");
    node.style.setProperty("--columns", count > 5 ? Math.ceil(count / 2) : count);
    node.setAttribute("role", "tablist");
    const tabs = Array.from({ length: count }, (_, i) => {
      const tab = el("button", "tabs__tab", String(i + 1).padStart(2, "0"));
      tab.type = "button";
      tab.setAttribute("role", "tab");
      tab.addEventListener("click", () => onPick(i));
      node.append(tab);
      return tab;
    });
    return { node, select(i) { tabs.forEach((tab, k) => tab.setAttribute("aria-selected", k === i ? "true" : "false")); } };
  }

  /* A results section fills one screen. --chrome is the height of everything a visitor sees with it but one media box
     (the navigation bar and the rest of the section); it is measured from the page, so a longer text simply leaves
     the video a little less room. The style sheet turns the height that remains into the media's width. Returns the
     measurement, for a caller whose own layout changes the section's height. */
  function fitToScreen(root, media) {
    const section = root.closest(".section"), nav = document.querySelector(".nav");
    const measure = () => root.style.setProperty("--chrome", (nav.offsetHeight + section.offsetHeight - media().offsetHeight) + "px");
    measure();
    window.addEventListener("resize", measure);
    document.fonts.ready.then(measure);
    return measure;
  }

  /* Previous / next buttons either side of `main`; the arrow keys do the same while `root` has focus. */
  function makeStage(root, main, step) {
    const stage = el("div", "carousel__stage");
    const prev = el("button", "carousel__arrow carousel__arrow--prev");
    const next = el("button", "carousel__arrow carousel__arrow--next");
    prev.type = next.type = "button";
    prev.innerHTML = next.innerHTML = ARROW;
    prev.setAttribute("aria-label", "Previous"); next.setAttribute("aria-label", "Next");
    prev.addEventListener("click", () => step(-1));
    next.addEventListener("click", () => step(1));
    root.tabIndex = 0;
    root.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") step(-1);
      if (e.key === "ArrowRight") step(1);
    });
    stage.append(prev, main, next);
    return stage;
  }

  /* One large video with previous / next: sections that compare methods. The example buttons sit in the inputs strip;
     play / pause and the timeline sit under the video. */
  function buildCarousel(root, section) {
    root.style.setProperty("--aspect", section.aspect);
    root.style.setProperty("--scale", section.scale || 1);
    const inputs = makeInputs(section.inputLabels);
    const length = el("span", "pill");
    const tabs = makeTabs(section.items.length, (i) => show(i));
    inputs.side.append(length, tabs.node);

    const slot = makeSlot(section.aspect, section.size);
    const frame = el("div", "media-frame");
    const body = el("div", "media-frame__body");
    if (section.rows) { frame.classList.add("has-rows"); body.append(makeRowTags(section.rows)); }
    body.append(slot.box);
    frame.append(makeLabels(section), body);
    const segments = makeSegments(slot.video, inputs);
    const main = el("div", "carousel__main");
    main.append(inputs.node, frame);
    main.append(segments.node);

    let current = 0;
    function show(i) {
      current = (i + section.items.length) % section.items.length;
      const item = section.items[current];
      inputs.show(item);
      length.textContent = item.frames ? "T = " + item.frames : ""; length.hidden = !item.frames;
      tabs.select(current);
      slot.load(item.src, item.rate);
      segments.show(item);
    }
    root.append(makeStage(root, main, (d) => show(current + d)));
    show(0);
    fitToScreen(root, () => slot.box);
  }

  /* The clip's controls under the video: a Play / Pause button and the timeline, one cell per prompt, as wide as the
     prompt lasts, each filled up to the playhead. Press or drag anywhere on the timeline to scrub (the clip pauses
     while the pointer is down); hovering a cell reads its prompt. A clip with one prompt, or none listed, gets one
     cell over its whole length: a plain progress bar. The inputs strip shows the prompt at the playhead, numbered when
     there are several. */
  function makeSegments(video, inputs) {
    const node = el("div", "segments");
    const toggle = el("button", "control-button", "Play / Pause");
    const bar = el("div", "segments__bar");
    toggle.type = "button";
    node.append(toggle, bar);
    let item = null, segments = null, cells = [], shown = -1, following = false, dragging = false, resume = false;
    function update() {
      const time = video.currentTime;
      let active = 0;
      segments.forEach(([start], k) => { if (time >= start) active = k; });
      if (active !== shown) {
        shown = active;
        inputs.setPrompt(segments[active][2], segments.length > 1 ? (active + 1) + " / " + segments.length : "");
      }
      cells.forEach((cell, k) => {
        const [start, end] = segments[k];
        cell.style.setProperty("--fill", Math.min(1, Math.max(0, (time - start) / (end - start))));
      });
    }
    function follow() {
      update();
      following = !video.paused;
      if (following) requestAnimationFrame(follow);
    }
    /* The time under a pointer: the cell it is over (or the nearest one, in a gap or past an end), then along it. */
    function scrub(clientX) {
      let k = cells.findIndex((cell) => clientX <= cell.getBoundingClientRect().right);
      if (k < 0) k = cells.length - 1;
      const box = cells[k].getBoundingClientRect(), [start, end] = segments[k];
      const along = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
      video.currentTime = Math.min(start + along * (end - start), segments[segments.length - 1][1] - 0.001);
      update();
    }
    function release() {
      if (!dragging) return;
      dragging = false;
      if (resume) video.play().catch(() => {});
    }
    function build() {
      segments = item.segments || [[0, video.duration || 1, item.prompt || ""]]; shown = -1; bar.textContent = "";
      cells = segments.map(([start, end, text]) => {
        const cell = el("span", "segments__cell");
        cell.title = text; cell.style.flexGrow = String(end - start);
        cell.append(el("span", "segments__track"));
        bar.append(cell);
        return cell;
      });
      update();
    }
    video.addEventListener("play", () => { if (!following) follow(); });
    video.addEventListener("seeked", update);
    video.addEventListener("loadedmetadata", () => { if (item && !item.segments) build(); });   // now the length is known
    toggle.addEventListener("click", () => {
      if (video.paused) { delete video.dataset.held; video.play().catch(() => {}); }
      else { video.dataset.held = "1"; video.pause(); }
    });
    bar.addEventListener("pointerdown", (e) => {
      dragging = true; resume = !video.paused;
      video.pause();
      bar.setPointerCapture(e.pointerId);
      scrub(e.clientX);
    });
    bar.addEventListener("pointermove", (e) => { if (dragging) scrub(e.clientX); });
    bar.addEventListener("pointerup", release);
    bar.addEventListener("pointercancel", release);
    return { node, show(next) { item = next; build(); } };
  }

  /* Sections that show only our results: `perPage` cards side by side, paged with the same arrows. Each card carries
     its own inputs strip above its video and its own controls row below. */
  function buildPager(root, section) {
    root.style.setProperty("--aspect", section.aspect);
    root.style.setProperty("--scale", section.scale || 1);
    root.style.setProperty("--per-page", section.perPage);
    const pages = [];
    for (let first = 0; first < section.items.length; first += section.perPage) {
      const grid = el("div", "pager__page");
      section.items.slice(first, first + section.perPage).forEach((item) => {
        const card = el("figure", "card");
        const slot = makeSlot(section.aspect, section.size);
        const inputs = makeInputs();
        const frame = el("div", "media-frame");
        frame.append(makeLabels(section), slot.box);
        const segments = makeSegments(slot.video, inputs);
        card.append(inputs.node, frame, segments.node);
        inputs.show(item);
        segments.show(item);
        grid.append(card);
        slot.load(item.src);
      });
      pages.push(grid);
    }
    const tabs = makeTabs(pages.length, (i) => show(i));
    const head = el("div", "pager__head");
    head.append(tabs.node);
    const main = el("div", "carousel__main");
    main.append(head, ...pages);
    let current = 0;
    function show(i) {
      current = (i + pages.length) % pages.length;
      pages.forEach((page, k) => { page.hidden = k !== current; });
      tabs.select(current);
    }
    root.append(makeStage(root, main, (d) => show(current + d)));
    show(0);
    fitToScreen(root, () => pages[current].querySelector(".slot"));
  }

  /* The interactive viewer: a 2 x 4 board over the same controls row as a carousel. The left 2 x 2 is one video of the
     baselines; the right 2 x 2 is our result as a mesh under an orbit camera (viewer.js), with a bar that shows what
     each mouse input does and resets the camera. The video is the clock: the
     mesh shows the moment the video is at (between two frames, a blend of them, so that it moves smoothly on a
     screen faster than the clip and at a slowed rate), so Play / Pause and the timeline drive both. An example's mesh (up to
     tens of MB) loads once the board is near the screen and is dropped when another example is picked. */
  function buildViewer(root, section) {
    root.style.setProperty("--aspect", "2 / 1");
    const inputs = makeInputs();
    const tabs = makeTabs(section.items.length, (i) => show(i));
    inputs.side.append(tabs.node);

    const slot = makeSlot("1 / 1", section.size);
    const labels = el("div", "viewer__labels");
    section.baselines.forEach((label) => labels.append(el("span", "viewer__label", label)));
    const baselines = el("div", "viewer__half");
    baselines.append(slot.box, labels);
    const canvas = el("canvas", "viewer__canvas");
    const status = el("span", "viewer__status");
    const bar = el("div", "viewer__bar");
    [["left", "Rotate", "Drag with the left button"], ["right", "Move", "Drag with the right button"], ["wheel", "Zoom", "Scroll"]].forEach(([part, action, how]) => {
      const entry = el("span", "viewer__key", action);
      entry.insertAdjacentHTML("afterbegin", '<svg viewBox="0 0 16 24" role="img" aria-label="' + how + ':"><rect x="1" y="1" width="14" height="22" rx="7"/>' + MOUSE[part] + '</svg>');
      bar.append(entry);
    });
    const reset = el("button", "viewer__reset", "Reset View");
    reset.type = "button";
    bar.append(reset);
    const ours = el("div", "viewer__half viewer__half--ours");
    ours.append(canvas, el("span", "viewer__label is-ours", "Ours"), status, bar);
    const board = el("div", "viewer__board media-frame");
    board.append(baselines, ours);

    const view = window.MeshView(canvas);
    const segments = makeSegments(slot.video, inputs);
    reset.addEventListener("click", () => view && view.reset());
    const main = el("div", "carousel__main");
    main.append(inputs.node, board, segments.node);

    let current = 0, near = false, ticking = false;
    let loaded = null, track = null, positions = null, frame = -1;   // `loaded`: the example in (or on its way into) the view
    let queue = Promise.resolve();                                   // one example decodes at a time
    if (!view) { status.textContent = "This browser cannot draw the interactive view (WebGL 2 is missing)."; bar.hidden = true; }

    async function load() {
      const id = section.items[current].id;
      if (!view || !near || loaded === id) return;
      loaded = id; track = null; frame = -1;
      view.clear();
      status.textContent = "Loading\u2026";
      try {
        const mesh = await window.ViewerDecoder.loadMesh(section.dir, id);
        const next = await window.ViewerDecoder.loadTrack(section.dir, id, mesh);
        if (section.items[current].id !== id) { loaded = null; return; }   // another example was picked meanwhile
        const camera = window.DEMO_CAMERAS[id];
        view.setMesh(mesh.index, mesh.vertices);
        view.setCamera(window.MeshView.adjust(camera, section.items[current].view));
        positions = new Float32Array(mesh.vertices * 3);
        track = next;
        status.textContent = "";
      } catch (error) {
        loaded = null;
        status.textContent = "The interactive view could not be loaded.";
      }
    }
    function tick() {
      if (track) {
        const now = Math.min(slot.video.currentTime * track.fps, track.frames - 1);   // fractional: the track blends its two nearest frames
        if (now !== frame) { frame = now; view.setPositions(track.positions(now, positions)); }
      }
      view.render();
      ticking = near;
      if (ticking) requestAnimationFrame(tick);
    }
    function show(i) {
      current = (i + section.items.length) % section.items.length;
      const item = section.items[current];
      tabs.select(current);
      inputs.show(item);
      slot.load(item.src, item.rate);
      segments.show(item);
      queue = queue.then(load);
    }
    root.append(makeStage(root, main, (d) => show(current + d)));
    show(0);
    fitToScreen(root, () => board);
    new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting;
      queue = queue.then(load);
      if (near && view && !ticking) tick();
    }, { rootMargin: "50% 0px" }).observe(board);
  }

  function buildHero() {
    const hero = document.querySelector(".hero");
    const video = hero.querySelector(".hero__video");
    video.addEventListener("loadeddata", () => hero.classList.add("has-video"));
    video.dataset.autoplay = "";
    video.src = DEMO.hero.src;
  }

  /* Only what is on screen plays: dozens of looping videos would otherwise decode at once. A clip the visitor paused
     (data-held) stays paused when it scrolls back into view. */
  function watchVideos() {
    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        const video = entry.target;
        video.dataset.visible = entry.isIntersecting ? "1" : "0";
        if (entry.isIntersecting && !video.dataset.held) video.play().catch(() => {});
        else video.pause();
      });
    }, { threshold: 0.2 });
    document.querySelectorAll("video[data-autoplay]").forEach((v) => seen.observe(v));
  }

  /* Captions of figures that stand side by side take the same number of lines. The boundary between the two captions
     moves away from the figures' own boundary, a few pixels at a time, until they do (or it starts to swing back). */
  function balanceCaptions() {
    const lines = (node) => Math.round(node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight));
    document.querySelectorAll(".figure-row").forEach((row) => {
      const [left, right] = row.querySelectorAll(".figure__caption");
      const shift = (px) => { left.style.marginRight = -px + "px"; right.style.marginLeft = px + "px"; };
      shift(0);
      if (getComputedStyle(row).flexDirection === "column") return;         // stacked on a narrow screen
      let px = 0, last = 0;
      for (let step = 0; step < 60; step++) {
        const more = Math.sign(lines(left) - lines(right));                  // +1: the left caption needs more room
        if (more === 0 || more === -last) break;
        last = more; px += 6 * more;
        shift(px);
      }
    });
  }

  function watchNav() {
    const links = new Map();
    document.querySelectorAll(".nav a").forEach((a) => links.set(a.getAttribute("href").slice(1), a));
    const seen = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((a, id) => a.classList.toggle("is-current", id === entry.target.id));
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    links.forEach((_, id) => seen.observe(document.getElementById(id)));
  }

  /* Prompts live in prompts.js: section sheet -> example id -> { prompt, segments }. An item's id is its video's name. */
  function withPrompts(section) {
    const sheet = (window.DEMO_PROMPTS || {})[section.prompts] || {};
    section.items.forEach((item) => {
      item.id = item.src.match(/(\w+)\.mp4$/)[1];
      Object.assign(item, sheet[item.id]);
    });
    return section;
  }

  buildHero();
  buildCarousel(document.querySelector('[data-build="textDriven"]'), withPrompts(DEMO.textDriven));
  buildViewer(document.querySelector('[data-build="viewer"]'), withPrompts(DEMO.viewer));
  buildCarousel(document.querySelector('[data-build="stickingFree"]'), withPrompts(DEMO.stickingFree));
  buildCarousel(document.querySelector('[data-build="longSequence"]'), withPrompts(DEMO.longSequence));
  buildPager(document.querySelector('[data-build="advanced"]'), withPrompts(DEMO.advanced));
  watchVideos();
  watchNav();
  /* The method figures fill one screen too; their captions' line count depends on the figures' width and the other
     way round, so the two are settled in turn. */
  const figures = document.querySelector(".figure-row");
  const refit = fitToScreen(figures, () => figures.querySelector(".figure__frame"));
  const settle = () => { balanceCaptions(); refit(); balanceCaptions(); refit(); };
  settle();
  window.addEventListener("resize", settle);
  document.fonts.ready.then(settle);
})();
