/* A canvas that draws one triangle mesh in normal colour (a face is coloured by its normal in view space, flat per
   face) under an orthographic turntable camera. WebGL 2, no dependencies.

     const view = MeshView(canvas);                 // null if the browser has no WebGL 2
     view.setMesh(index, vertices);                 // Uint32Array of triangle corners, vertex count
     view.setPositions(positions);                  // Float32Array(3 * vertices), as often as the mesh moves
     view.setCamera({ centre, direction, scale });  // looks along `direction` at `centre`; `scale` = view height
     view.render();                                 // draws if anything changed since the last call

   Drag turns the camera about its centre (world +Y stays up); Shift-drag or the right button moves it; pinch zooms.
   The wheel zooms whenever the pointer is over the canvas, without a press first: over the canvas it never
   scrolls the page. */
(function () {
  "use strict";
  const VERTEX = `#version 300 es
    in vec3 position; uniform mat4 view; uniform vec3 clip; out vec3 eye;
    void main() { eye = (view * vec4(position, 1.0)).xyz; gl_Position = vec4(eye * clip, 1.0); }`;
  const FRAGMENT = `#version 300 es
    precision highp float; in vec3 eye; out vec4 colour;
    void main() { colour = vec4(normalize(cross(dFdx(eye), dFdy(eye))) * 0.5 + 0.5, 1.0); }`;
  const DEPTH = 10;                        // the depth range, in view heights of the opening camera, either side of the centre
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  /* Camera axes in world space: right, up, and back (from the centre towards the camera). */
  function axes(azimuth, elevation) {
    const ca = Math.cos(azimuth), sa = Math.sin(azimuth), ce = Math.cos(elevation), se = Math.sin(elevation);
    return { right: [ca, 0, -sa], up: [-se * sa, ce, -se * ca], back: [ce * sa, se, ce * ca] };
  }

  function angles(direction) {
    const length = Math.hypot(...direction);
    return { azimuth: Math.atan2(-direction[0], -direction[2]), elevation: Math.asin(-direction[1] / length) };
  }

  function MeshView(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true });
    if (!gl) return null;
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    const uView = gl.getUniformLocation(program, "view"), uClip = gl.getUniformLocation(program, "clip");
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    const aPosition = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 3, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0, 0, 0, 0);

    let count = 0, dirty = true, home = null, camera = null;

    function draw() {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      dirty = false;
      if (!count || !camera) return;
      const { right, up, back } = axes(camera.azimuth, camera.elevation), t = camera.centre;
      gl.uniformMatrix4fv(uView, false, [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, t), -dot(up, t), -dot(back, t), 1]);
      gl.uniform3f(uClip, 2 * canvas.height / (camera.scale * canvas.width), 2 / camera.scale, -1 / (DEPTH * home.scale));
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    }

    function zoom(factor) {
      camera.scale = Math.min(Math.max(camera.scale * factor, home.scale / 8), home.scale * 4);
      dirty = true;
    }

    const pointers = new Map();              // pointer id -> [x, y, moves the camera instead of turning it]
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY, e.shiftKey || e.button !== 0]);
    });
    canvas.addEventListener("pointermove", (e) => {
      const last = pointers.get(e.pointerId);
      if (!last || !camera) return;
      const dx = e.clientX - last[0], dy = e.clientY - last[1];
      if (pointers.size === 2) {
        const other = [...pointers].find(([id]) => id !== e.pointerId)[1];
        const before = Math.hypot(last[0] - other[0], last[1] - other[1]), after = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
        if (before > 0 && after > 0) zoom(before / after);
      } else if (last[2]) {
        const { right, up } = axes(camera.azimuth, camera.elevation), unit = camera.scale / canvas.clientHeight;
        camera.centre = camera.centre.map((c, k) => c - right[k] * dx * unit + up[k] * dy * unit);
      } else {
        const turn = 2 * Math.PI / canvas.clientHeight;
        camera.azimuth -= dx * turn;
        camera.elevation = Math.min(Math.max(camera.elevation + dy * turn, -1.55), 1.55);
      }
      last[0] = e.clientX; last[1] = e.clientY;
      dirty = true;
    });
    const release = (e) => pointers.delete(e.pointerId);
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      if (!camera) return;
      e.preventDefault();
      zoom(Math.exp(e.deltaY * (e.deltaMode === 1 ? 16 : 1) * 0.0015));
    }, { passive: false });

    return {
      setMesh(index, vertices) {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
        gl.bufferData(gl.ARRAY_BUFFER, vertices * 12, gl.DYNAMIC_DRAW);
        count = index.length; dirty = true;
      },
      setPositions(positions) { gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions); dirty = true; },
      setCamera({ centre, direction, scale }) {
        home = Object.assign({ centre: centre.slice(), scale }, angles(direction));
        this.reset();
      },
      reset() { if (home) { camera = Object.assign({}, home); dirty = true; } },
      clear() { count = 0; dirty = true; },
      render() {
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.round(canvas.clientWidth * ratio), height = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; dirty = true; }
        if (dirty && width && height) draw();
      },
    };
  }

  /* `camera` re-framed by hand: the subject `zoom` times larger, seen from `turn` degrees further to the camera's
     right and `tilt` degrees higher, and placed `shift` view heights further right and `lift` further up the picture. */
  MeshView.adjust = function (camera, { zoom = 1, turn = 0, tilt = 0, shift = 0, lift = 0 } = {}) {
    const { azimuth, elevation } = angles(camera.direction), degree = Math.PI / 180;
    const { right, up, back } = axes(azimuth + turn * degree, elevation + tilt * degree), scale = camera.scale / zoom;
    return { centre: camera.centre.map((c, k) => c - (right[k] * shift + up[k] * lift) * scale), direction: back.map((b) => -b), scale };
  };

  window.MeshView = MeshView;
})();
