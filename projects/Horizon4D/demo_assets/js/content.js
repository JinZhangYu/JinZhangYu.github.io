/* Everything the page shows that is not layout: one entry per video. demo.js builds the page from this object.

   A video is ONE composited file per example: its panels sit side by side in the order of `columns` (and one row per
   entry of `rows`), without any text burnt in; the page draws the labels over it, so the picture must be an exact
   grid. `aspect` is that file's width / height and reserves its box before it loads. While a file is missing, its box
   shows the path and the expected size instead, so the layout can be judged before the videos exist.

   Text is not in this file: prompts come from prompts.js (generated from the prompt sheets by
   tools/build_prompts.py). A section names its sheet in `prompts`; an item reads the row named like its video. An
   example whose prompt changes along the clip has timed segments there, and the page follows them.

   The method's input mesh is not a frame of any result (a generated clip does not start in the input pose), so every
   example also names a still picture of it, `input` (PNG, 4:3), shown with the prompt above the results. An example
   whose motion is too quick to follow plays slower: `rate`, a fraction of the normal speed. A section whose media
   should not fill the page gives `scale`, the share of the available size they take.

   Encode as H.264 (yuv420p, no audio, +faststart) so every browser plays it from disk; all paths are relative to
   demo.html. Loaded with a plain <script> tag: the page must work when opened from a folder (file://), where
   fetch() and ES modules are blocked. */
window.DEMO = {
  hero: { src: "demo_assets/videos/hero/hero.mp4", size: "1920 x 1080, 8-12 s loop" },

  textDriven: {
    prompts: "text_driven",
    columns: [{ label: "AnimateAnyMesh" }, { label: "Motion 3-to-4" }, { label: "ActionMesh" }, { label: "BiMotion" }, { label: "UniMate" }, { label: "Ours", ours: true }],
    rows: ["Color", "Normal"],
    aspect: "2400 / 800", size: "2400 x 800 (6 x 2 square tiles of 400)",
    items: [
      { src: "demo_assets/videos/text_driven/ex10.mp4", input: "demo_assets/images/inputs/text_driven/ex10.png" },
      { src: "demo_assets/videos/text_driven/ex08.mp4", input: "demo_assets/images/inputs/text_driven/ex08.png" },
      { src: "demo_assets/videos/text_driven/ex06.mp4", input: "demo_assets/images/inputs/text_driven/ex06.png" },
      { src: "demo_assets/videos/text_driven/ex04.mp4", input: "demo_assets/images/inputs/text_driven/ex04.png" },
      { src: "demo_assets/videos/text_driven/ex02.mp4", input: "demo_assets/images/inputs/text_driven/ex02.png" },
      { src: "demo_assets/videos/text_driven/ex05.mp4", input: "demo_assets/images/inputs/text_driven/ex05.png" },
      { src: "demo_assets/videos/text_driven/ex03.mp4", input: "demo_assets/images/inputs/text_driven/ex03.png" },
      { src: "demo_assets/videos/text_driven/ex07.mp4", input: "demo_assets/images/inputs/text_driven/ex07.png" },
      { src: "demo_assets/videos/text_driven/ex01.mp4", input: "demo_assets/images/inputs/text_driven/ex01.png" },
      { src: "demo_assets/videos/text_driven/ex09.mp4", input: "demo_assets/images/inputs/text_driven/ex09.png" },
    ],
  },

  /* The interactive viewer's board is 2 x 4. Its left 2 x 2 is ONE square video of the baselines, in the order of
     `baselines` row by row. Its right 2 x 2 is our result as a mesh the visitor can turn: an example named like
     its video, exNN, has the payloads <dir>/exNN_mesh.js and <dir>/exNN_ours.js (decoded by viewer_decoder.js) and
     its opening view in cameras.js. That view is the camera the video was rendered with; `view` re-frames it by hand
     where our result sits badly in it: `zoom` times larger, seen from `turn` degrees further right and `tilt` degrees
     higher, placed `shift` view heights further right and `lift` further up. The video is the clock: the mesh shows the frame the video is at, so both have the same length. */
  viewer: {
    prompts: "viewer", dir: "demo_assets/viewer",
    baselines: ["Motion 3-to-4", "ActionMesh", "BiMotion", "UniMate"],
    size: "960 x 960 (2 x 2 square tiles of 480)",
    items: [
      { src: "demo_assets/videos/viewer/ex01.mp4", input: "demo_assets/images/inputs/viewer/ex01.png" },
      { src: "demo_assets/videos/viewer/ex08.mp4", input: "demo_assets/images/inputs/viewer/ex08.png" },
      { src: "demo_assets/videos/viewer/ex07.mp4", input: "demo_assets/images/inputs/viewer/ex07.png" },
      { src: "demo_assets/videos/viewer/ex06.mp4", input: "demo_assets/images/inputs/viewer/ex06.png", rate: 0.9 },
      { src: "demo_assets/videos/viewer/ex09.mp4", input: "demo_assets/images/inputs/viewer/ex09.png" },
      { src: "demo_assets/videos/viewer/ex04.mp4", input: "demo_assets/images/inputs/viewer/ex04.png" },
      { src: "demo_assets/videos/viewer/ex05.mp4", input: "demo_assets/images/inputs/viewer/ex05.png" },
      { src: "demo_assets/videos/viewer/ex10.mp4", input: "demo_assets/images/inputs/viewer/ex10.png" },
    ],
  },

  /* The mesh is shown twice, as each side of the comparison sees it: without parts (one component, without
     T-Voxels), and coloured by the parts T-Voxels keep apart. `input` lists the two pictures in the order of `inputLabels`. */
  stickingFree: {
    prompts: "sticking_free", inputLabels: ["Static Mesh w/o Parts", "Static Mesh w/ Parts"], scale: 0.9,
    groups: [{ label: "Without T-Voxels", span: 3 }, { label: "With T-Voxels (Ours)", span: 3, ours: true }],
    columns: [{ label: "Left" }, { label: "Front" }, { label: "Right" }, { label: "Left" }, { label: "Front" }, { label: "Right" }],
    aspect: "2880 / 600", size: "2880 x 600 (6 tiles of 480 x 600)",
    items: [
      { src: "demo_assets/videos/sticking_free/ex01.mp4", input: ["demo_assets/images/inputs/sticking_free/ex01.png", "demo_assets/images/inputs/sticking_free/ex01_parts.png"] },
      { src: "demo_assets/videos/sticking_free/ex02.mp4", input: ["demo_assets/images/inputs/sticking_free/ex02.png", "demo_assets/images/inputs/sticking_free/ex02_parts.png"] },
    ],
  },

  /* `frames`: the clip's length T, shown beside the example buttons. */
  longSequence: {
    prompts: "long_sequence", scale: 0.9,
    columns: [{ label: "AnimateAnyMesh" }, { label: "BiMotion" }, { label: "UniMate" }, { label: "Ours", ours: true }],
    aspect: "1920 / 480", size: "1920 x 480 (4 tiles of 480)",
    items: [
      { src: "demo_assets/videos/long_sequence/ex01.mp4", input: "demo_assets/images/inputs/long_sequence/ex01.png", frames: 3600 },
      { src: "demo_assets/videos/long_sequence/ex02.mp4", input: "demo_assets/images/inputs/long_sequence/ex02.png", frames: 1024 },
    ],
  },

  advanced: {
    prompts: "advanced", scale: 0.9,
    columns: [{ label: "Color" }, { label: "Normal" }],
    aspect: "960 / 480", size: "960 x 480 (2 tiles of 480)", perPage: 2,
    items: [
      { src: "demo_assets/videos/advanced/ex01.mp4", input: "demo_assets/images/inputs/advanced/ex01.png" },
      { src: "demo_assets/videos/advanced/ex02.mp4", input: "demo_assets/images/inputs/advanced/ex02.png" },
      { src: "demo_assets/videos/advanced/ex03.mp4", input: "demo_assets/images/inputs/advanced/ex03.png" },
      { src: "demo_assets/videos/advanced/ex04.mp4", input: "demo_assets/images/inputs/advanced/ex04.png" },
    ],
  },
};
