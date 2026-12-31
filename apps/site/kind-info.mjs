// What each kind of picture can and cannot do, in plain words: the one text behind the "About ..." button in the header. Every `can` line names its evidence: a
// capability of knowledge/capabilities.json, an interaction `mode:` of knowledge/interaction-capabilities.json that is IMPLEMENTED, a `recipe:` the site can run, or a `visual:` rule of teaching-policy.mjs.
// A test checks them, so change this file together with the registries. Say here what is experimental or missing; never promise more than the evidence.
export const KIND_INFO = Object.freeze({
  native: {
    state: 'The main kind, and the default.', best: 'Most lessons: concepts, worked problems, derivations, graphs and revision.',
    can: [
      ['Text, shapes, arrows and pictures, drawn step by step', 'core2d', 'images'], ['Typeset formulas and worked steps', 'math'], ['Graphs and geometry that Vession works out itself', 'graph', 'recipe:function-plot', 'recipe:circle-geometry'],
      ['Movement, changing shapes and camera zoom', 'motion2', 'morph', 'camera2'], ['Moving models: spring, pendulum, projectile and simple circuit', 'spring1', 'pendulum1', 'projectile1', 'circuit1'],
      ['Student activities: questions, tapping, dragging and sorting', 'assessment', 'mode:TAP_SELECT', 'mode:DRAG_MOVE', 'mode:DRAG_DROP'], ['A tutor with a speech bubble, and your recorded voice', 'audio-recorded'],
    ],
    cannot: ['Mark answers written by hand', 'Let students drag the terms of an equation', 'Give students free handles to resize or turn a drawing'],
    where: [['Quick Teacher', 'choose “Native” at the top of the sidebar'], ['Teacher Studio', 'set Drawing to “Native 2D”'], ['Curriculum', 'always Native 2D'], ['New video, step 2', 'choose “Simple 2D slides” or “Animated diagrams”']],
  },
  layered: {
    state: 'Experimental.', best: 'Stories, places, journeys and introductions, where a feeling of depth helps.',
    can: [
      ['Three ready places: garden, classroom and mountain path', 'recipe:layered-environment'], ['A drawn person who walks through the place', 'recipe:walker'], ['A camera that moves sideways and zooms in up to 1.5 times', 'recipe:layered-environment'],
      ['Diagrams and graphs in the same video', 'recipe:function-plot', 'recipe:annotated-diagram'], ['In lessons: a scene in two or three depth layers, beside the ordinary board', 'visual:layered'], ['Questions and activities in lessons, as in Native', 'assessment'],
    ],
    cannot: ['Turn around an object or show its back: every picture is flat', 'Use 3D models', 'Draw Curriculum lessons'],
    where: [['Quick Teacher', 'choose “2.5D” at the top of the sidebar'], ['Teacher Studio', 'set Drawing to “2.5D layers”'], ['New video, step 2', 'choose the card with “Layered 2.5D”, then choose it under Picture style']],
  },
  solid: {
    state: 'Experimental. The present features are kept, but no new 3D work is planned now.', best: 'Solids and volumes, one object from all sides, and how a machine moves.',
    can: [
      ['Solids that students can turn: cube, box, ball, cylinder, cone and pyramid', 'primitive3d', 'mode:ROTATE_SOLID'], ['Tapping a face of a cube, box or pyramid', 'mode:PICK_FACE'], ['An approved 3D object with a moving camera', 'model3dpbr', 'camera3d'],
      ['Finished machine demonstrations with gears and cranks', 'linkage3d', 'pose3d'], ['A cut through an object to show its inside, in finished demonstrations', 'cutaway3d'], ['People in rooms, a garden or a street, when those files are on this computer', 'skin3d', 'env3d'],
    ],
    cannot: ['Make a new machine with many moving parts from your words', 'Hide one simple solid behind another in a lesson', 'Add sound to object videos', 'Mix 2D and 3D scenes in one video', 'Draw Curriculum lessons'],
    where: [['Quick Teacher', 'press “3D” at the top right, then open Quick Teacher (simple solids only)'], ['Teacher Studio', 'set Drawing to “Basic 3D solids” (simple solids only)'], ['New video, step 2', 'choose “Existing 3D”'], ['Shot editor', 'change the camera and light of a 3D production file'], ['Story production', 'a street scene with 3D people']],
  },
});
