import { LOOKS } from './looks.mjs';
export { LOOKS };

// Public taxonomy for the Vession site: the ONE registry behind home cards, category and use-case pages,
// search aliases, role shortcuts and guided-creation presets. Edit data here, never branch the UI per category.
// Public names are independent of internal audience enums; AUDIENCES maps them (ADR-free: nothing here reaches the wire).
// Pure data + validation: runs in the browser and in Node tests. No I/O.

/** Public audience label -> internal intended-viewer enum used by the authoring flow (apps/console spatial brief). */
export const AUDIENCES = Object.freeze([
  { id: 'under-8', label: 'Under 8', internal: 'CHILD_U8', grade: 'Children under 8' },
  { id: '8-12', label: '8–12', internal: 'CHILD_8_12', grade: 'Children aged 8 to 12' },
  { id: '13-17', label: '13–17', internal: 'TEEN_13_17', grade: 'Teenagers aged 13 to 17' },
  { id: 'college', label: 'College', internal: 'UNDERGRADUATE', grade: 'Undergraduate students' },
  { id: 'graduate', label: 'Graduate', internal: 'GRADUATE', grade: 'Graduate students' },
  { id: 'professional', label: 'Working professional', internal: 'WORKING_PROFESSIONAL', grade: 'Working professionals' },
  { id: 'general', label: 'General audience', internal: 'GENERAL_ADULT', grade: 'General adult audience' },
  { id: 'expert', label: 'Expert', internal: 'EXPERT', grade: 'Experts' },
]);

export const THEMES = Object.freeze([
  { id: 'AUTO', label: 'Automatic (white board, black drawings)', hint: '' },
  { id: 'WHITEBOARD', label: 'Whiteboard', hint: 'White board, black text and drawings, explained step by step.' },
  { id: 'TECHNICAL_CUTAWAY', label: 'Technical cutaway', hint: 'Real objects and moving mechanisms first, with clear part names.' },
  { id: 'CLASSROOM', label: 'Classroom', hint: 'Structured sections with worked examples.' },
  { id: 'SCIENTIFIC', label: 'Scientific', hint: 'Precise labelled diagrams.' },
  { id: 'MINIMAL_MONOCHROME', label: 'Minimal monochrome', hint: 'Very little text, black line drawings only.' },
  { id: 'STORY_EXPLAINER', label: 'Story explainer', hint: 'Visual storytelling with short text.' },
]);

/** What a visitor can ask for. `native` = playable in the browser now; `console` = needs the Console workspace. */
export const OUTPUTS = Object.freeze([
  { id: 'lesson', label: 'Interactive visual lesson', note: 'Plays in the browser with Vession’s native player.', native: true },
  { id: 'explainer', label: 'Animated explainer', note: 'Plays in the browser with Vession’s native player.', native: true },
  { id: 'video', label: 'Video (MP4)', note: 'Made from the finished lesson in Dev mode; needs FFmpeg on your computer.', native: false },
  { id: 'vertical', label: 'Vertical Reel / Short', note: '9:16 shape applies to the MP4 export in Dev mode; the in-browser preview stays 16:9.', native: false },
]);

export const NARRATIONS = Object.freeze([
  { id: 'none', label: 'No narration' },
  { id: 'script', label: 'Narration script (text only)' },
]);

export const LANGUAGES = Object.freeze([
  { id: 'en-IN', label: 'English (India)' }, { id: 'en-US', label: 'English (US)' }, { id: 'en-GB', label: 'English (UK)' },
  { id: 'hi-IN', label: 'Hindi' }, { id: 'ml-IN', label: 'Malayalam' }, { id: 'ta-IN', label: 'Tamil' },
]);

export const DURATIONS = Object.freeze([
  { id: 0.5, label: '30 seconds' }, { id: 0.75, label: '45 seconds' }, { id: 1, label: '1 minute' }, { id: 2, label: '2 minutes' }, { id: 3, label: '3 minutes' },
  { id: 5, label: '5 minutes' }, { id: 10, label: '10 minutes' }, { id: 15, label: '15 minutes' }, { id: 20, label: '20 minutes' }, { id: 25, label: '25 minutes' },
]);
/** The authoring prompt supports 1–25 minutes (apps/console/quality.mjs); shorter presets round up there and say so. */
export const MIN_PROMPT_MINUTES = 1;
export const MAX_PROMPT_MINUTES = 25;

/**
 * Question families: which extra questions a use case asks. Each answer becomes one labelled requirement in the prompt.
 * kind: text | area | choice.
 */
export const FAMILIES = Object.freeze({
  lesson: { guard: ['Teach in a clear order: introduction, explanation, worked example, check question.'], questions: [
    { id: 'objective', label: 'What should a learner be able to do afterwards?', kind: 'text' },
    { id: 'prereq', label: 'What do they already know?', kind: 'text' },
    { id: 'worked', label: 'A worked example or practice question to include (optional)', kind: 'area' },
  ] },
  reel: { guard: ['Open with the hook in the first scene. Keep text short and large. Use only supported features.'], questions: [
    { id: 'hook', label: 'Hook: the first line or image that stops the scroll', kind: 'text' },
    { id: 'message', label: 'Key message', kind: 'text' },
    { id: 'cta', label: 'Call to action (optional)', kind: 'text' },
  ] },
  news: { guard: [
    'Use ONLY the supplied evidence. Mark every reconstruction on screen with the words "Reconstruction".',
    'Separate confirmed facts from disputed claims. Never invent quotes, dates, places or numbers. Do not present it as published reporting.',
  ], needsSource: true, questions: [
    { id: 'facts', label: 'Confirmed facts, one per line', kind: 'area' },
    { id: 'dates', label: 'Event dates and place', kind: 'text' },
    { id: 'disputed', label: 'Disputed or unverified claims (shown as unverified)', kind: 'area' },
  ] },
  engineering: { guard: ['Use only supported motion and drawings; if a mechanism cannot be shown live, show it as a stepped sequence.', 'Check every ratio, angle and unit by hand.'], questions: [
    { id: 'machine', label: 'Machine, system or algorithm', kind: 'text' },
    { id: 'sequence', label: 'Operation sequence, step by step', kind: 'area' },
    { id: 'units', label: 'Dimensions and units, if they matter', kind: 'text' },
  ] },
  business: { guard: ['Use company-neutral wording unless approved names are supplied. No invented statistics, customers or claims.'], questions: [
    { id: 'outcome', label: 'Intended outcome for the viewer', kind: 'text' },
    { id: 'brand', label: 'Brand colours or wording to respect (optional)', kind: 'text' },
    { id: 'use', label: 'Internal only or public?', kind: 'choice', options: ['Internal', 'Public'] },
  ] },
  training: { guard: [
    'This is an educational explanation of a SIMULATED procedure. It is not certified operational training and must say so in the last scene.',
    'Use only the supplied approved procedure; do not add steps.',
  ], needsSource: true, questions: [
    { id: 'outcome', label: 'What should a trainee be able to do?', kind: 'text' },
    { id: 'workforce', label: 'Who is it for?', kind: 'text' },
    { id: 'caveat', label: 'Compliance caveat to show (optional)', kind: 'text' },
  ] },
  story: { guard: ['Fictional characters only; no real person’s likeness or voice. Use only supported character actions.'], questions: [
    { id: 'setting', label: 'Setting', kind: 'text' },
    { id: 'characters', label: 'Characters (fictional)', kind: 'text' },
    { id: 'ending', label: 'Ending or tone', kind: 'text' },
  ] },
  data: { guard: ['Use hypothetical numbers unless real data is supplied. This is general education, not personal advice.', 'Recompute every figure and show the working.'], questions: [
    { id: 'numbers', label: 'Numbers or data to use', kind: 'area' },
    { id: 'insight', label: 'The one insight a viewer should take away', kind: 'text' },
  ] },
  science: { guard: ['Take every fact from the supplied source or well-established textbook science; no clinical or safety advice.', 'Recompute every value with units.'], questions: [
    { id: 'concept', label: 'Core concept to get across', kind: 'text' },
    { id: 'misconception', label: 'A common misconception to address (optional)', kind: 'text' },
  ] },
  industrial: { guard: ['Use only supported mechanisms and assets; say so rather than faking unsupported behaviour.'], questions: [
    { id: 'machine', label: 'Assembly or machine family', kind: 'text' },
    { id: 'sequence', label: 'Operation or assembly sequence', kind: 'area' },
    { id: 'fidelity', label: 'Detail level', kind: 'choice', options: ['Simple schematic', 'Technical cutaway'] },
  ] },
});

// ---- the nine categories ------------------------------------------------------------------------

const uc = (id, title, description, family, intents, extra = {}) => ({ id, title, description, family, intents, ...extra });

export const CATEGORIES = Object.freeze([
  { id: 'education', title: 'Education & Teaching', h1: 'Create visual lessons', icon: 'board',
    card: 'Teach difficult concepts with visual lessons, diagrams and guided practice.',
    aliases: ['teach', 'lesson', 'school', 'class', 'exam', 'tutor', 'coaching', 'course', 'quiz', 'student'],
    uses: [
      uc('concept-explainer', 'Concept explainer', 'One idea, explained visually at the right level.', 'lesson',
        ['Explain Pythagoras with animated squares', 'How does a lever give you an advantage?'],
        { exampleIds: ['i15-1-theorem-2d'], audience: 'college', minutes: 2, theme: 'WHITEBOARD', defaultTitle: 'Pythagoras with animated squares' }),
      uc('classroom-lesson', 'Classroom lesson', 'A structured lesson: introduction, explanation, worked example, check.', 'lesson',
        ['Chords of a circle for class 9', 'Newton’s second law with a worked example'], { exampleIds: ['i15-1-theorem-2d'], audience: '13-17', minutes: 5, theme: 'CLASSROOM' }),
      uc('exam-preparation', 'Exam preparation', 'Difficult exam concepts plus practice questions.', 'lesson',
        ['Projectile motion: the five questions students get wrong', 'Quadratic equations revision with practice'], { exampleIds: ['i15-1-theorem-2d'], audience: '13-17', minutes: 5, theme: 'CLASSROOM' }),
      uc('course-module', 'Course module', 'A repeatable module for a course or syllabus unit.', 'lesson',
        ['Module 3: Binary search, step by step', 'Unit 2: Heat transfer fundamentals'], { audience: 'college', minutes: 10, theme: 'CLASSROOM' }),
      uc('interactive-quiz', 'Interactive quiz', 'Questions with immediate feedback beside the object.', 'lesson',
        ['Label the parts of a plant cell', 'Order the steps of the water cycle'], { audience: '8-12', minutes: 2, theme: 'WHITEBOARD' }),
      uc('student-project', 'Student project', 'Explain what you learned, for a class or a submission.', 'lesson',
        ['My science fair project on solar cookers', 'A history project: the Silk Road'], { audience: '13-17', minutes: 2, theme: 'STORY_EXPLAINER' }),
    ] },
  { id: 'content', title: 'Content Creation', h1: 'Create videos and visual stories', icon: 'screen',
    card: 'Make visual explainers, Reels, Shorts and stories for your audience.',
    aliases: ['youtube', 'reel', 'short', 'video', 'news', 'creator', 'story', 'social', 'documentary', 'instagram'],
    uses: [
      uc('youtube-explainer', 'YouTube explainer', 'A clear narrated visual explainer.', 'reel',
        ['How metro trains work', 'Why do aeroplanes fly?'], { audience: 'general', minutes: 5, theme: 'STORY_EXPLAINER', output: 'video' }),
      uc('reel-short', 'Reel or Short', 'A 30–60 second vertical explainer with a hook.', 'reel',
        ['How metro trains work in 45 seconds', 'Why does a gyroscope not fall over?'],
        { audience: 'general', minutes: 0.75, theme: 'STORY_EXPLAINER', output: 'vertical', defaultTitle: 'How metro trains work in 45 seconds' }),
      uc('news-explainer', 'News explainer', 'A source-grounded explainer with labelled reconstructions. Needs your evidence.', 'news',
        ['Explain a supplied news report with a labelled reconstruction', 'An evergreen explainer on how elections are counted'],
        { audience: 'general', minutes: 2, theme: 'STORY_EXPLAINER', note: 'Without evidence, pick an evergreen topic; Vession never invents reporting and publishes nothing.' }),
      uc('documentary', 'Documentary segment', 'A visual segment from supplied research.', 'reel',
        ['The history of the printing press', 'How a bridge is built'], { audience: 'general', minutes: 5, theme: 'STORY_EXPLAINER' }),
      uc('social-story', 'Social story', 'A short visual story for social channels.', 'reel',
        ['A day in the life of a lighthouse keeper', 'The story of a single raindrop'], { audience: 'general', minutes: 1, theme: 'STORY_EXPLAINER', output: 'vertical' }),
    ] },
  { id: 'business', title: 'Business & Marketing', h1: 'Explain your business visually', icon: 'chart',
    card: 'Show what your product does and explain ideas to customers.',
    aliases: ['product', 'saas', 'promo', 'pitch', 'customer', 'campaign', 'marketing', 'startup', 'agency'],
    uses: [
      uc('product-promo', 'Product promo', 'A short visual story about what a product does.', 'business',
        ['A 60-second promo for a fictional smart thermostat', 'What our app does in one minute'], { audience: 'general', minutes: 1, theme: 'MINIMAL_MONOCHROME' }),
      uc('saas-walkthrough', 'SaaS walkthrough', 'Explain a workflow step by step with minimal diagrams.', 'business',
        ['Explain a fictional SaaS onboarding workflow', 'How an invoice moves through approval'], { audience: 'professional', minutes: 1, theme: 'MINIMAL_MONOCHROME', defaultTitle: 'A fictional SaaS onboarding workflow' }),
      uc('customer-explainer', 'Customer explainer', 'Help customers understand a service or a process.', 'business',
        ['How our delivery tracking works', 'What happens after you place an order'], { audience: 'general', minutes: 2, theme: 'WHITEBOARD' }),
      uc('pitch-visual', 'Pitch visual', 'Make an idea clear in a pitch.', 'business',
        ['Our market opportunity in three diagrams', 'How our solution is different'], { audience: 'professional', minutes: 2, theme: 'MINIMAL_MONOCHROME' }),
      uc('campaign-story', 'Campaign story', 'A visual story for a campaign.', 'business',
        ['A seasonal campaign story for a fictional bakery', 'A cause campaign explained visually'], { audience: 'general', minutes: 1, theme: 'STORY_EXPLAINER' }),
    ] },
  { id: 'training', title: 'Corporate Training', h1: 'Make training visible', icon: 'steps',
    card: 'Make procedures and workplace skills easier to understand.',
    aliases: ['onboarding', 'process', 'equipment', 'safety', 'soft skills', 'workplace', 'sop', 'procedure', 'induction'],
    uses: [
      uc('onboarding', 'Onboarding', 'Welcome new people and explain how things work.', 'business',
        ['How a new hire’s first week works', 'Where things are and who to ask'], { audience: 'professional', minutes: 2, theme: 'WHITEBOARD' }),
      uc('process-training', 'Process training', 'Walk through a business process.', 'training',
        ['How a purchase request is approved', 'The goods-receipt process'], { audience: 'professional', minutes: 5, theme: 'WHITEBOARD' }),
      uc('equipment-operation', 'Equipment operation', 'A simulated explanation of an approved procedure. Needs your procedure text.', 'training',
        ['A safe simulated machine shutdown sequence', 'Start-up checks for a compressor'],
        { audience: 'professional', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['pro01-dev-valve', 'pro-a-live'], defaultTitle: 'A safe simulated machine shutdown sequence',
          note: 'Educational explanation only; not certified operational training.' }),
      uc('safety-awareness', 'Safety awareness', 'Make safety rules clear and memorable.', 'training',
        ['Lock-out tag-out explained', 'Spotting trip hazards'], { audience: 'professional', minutes: 3, theme: 'WHITEBOARD', note: 'Educational explanation only; not certified safety training.' }),
      uc('soft-skills', 'Soft skills', 'Communication and teamwork, shown visually.', 'business',
        ['Giving feedback in four steps', 'Running a good meeting'], { audience: 'professional', minutes: 2, theme: 'STORY_EXPLAINER' }),
    ] },
  { id: 'engineering', title: 'Engineering & Technology', h1: 'Visualize engineering and technology', icon: 'gear',
    card: 'Visualize machines, code, systems and technical processes.',
    aliases: ['machine', 'mechanical', 'code', 'algorithm', 'circuit', 'robot', 'simulation', 'cutaway', 'crank', 'gear'],
    uses: [
      uc('mechanical-cutaway', 'Mechanical cutaway', 'See how a mechanism moves.', 'engineering',
        ['Show crank-slider movement', 'How a gear pair changes speed'],
        { audience: 'college', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['pro-a-live', 'ad03-ad04'], defaultTitle: 'Crank-slider movement' }),
      uc('electronics', 'Electronics', 'Circuits and components explained.', 'engineering',
        ['Series and parallel circuits', 'How a transistor switches'], { audience: 'college', minutes: 3, theme: 'SCIENTIFIC' }),
      uc('software-algorithm', 'Software algorithm', 'Step through an algorithm visually.', 'engineering',
        ['Binary search step by step', 'How quicksort partitions an array'], { audience: 'college', minutes: 5, theme: 'WHITEBOARD' }),
      uc('robotics', 'Robotics', 'How a robot senses, plans and moves.', 'engineering',
        ['How a robot arm picks up a box', 'Sensing and avoiding obstacles'], { audience: 'college', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['ad07-handling'] }),
      uc('engineering-simulation', 'Engineering simulation', 'Show a physical behaviour with real numbers.', 'engineering',
        ['A spring-mass system', 'Braking distance of a car'], { audience: 'college', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['ad03-ad04'],
          note: 'Live interaction only where the engine supports the simulation; otherwise a stepped sequence is used.' }),
    ] },
  { id: 'science', title: 'Science & Healthcare', h1: 'Bring science to life', icon: 'atom',
    card: 'Explain scientific concepts, anatomy and physical processes.',
    aliases: ['physics', 'chemistry', 'biology', 'anatomy', 'heart', 'earth', 'space', 'health', 'medical', 'cell'],
    uses: [
      uc('physics', 'Physics', 'Forces, motion, light and energy.', 'science',
        ['Projectile motion with real numbers', 'How a lens forms an image'], { audience: '13-17', minutes: 3, theme: 'SCIENTIFIC' }),
      uc('chemistry', 'Chemistry', 'Particles, reactions and structures.', 'science',
        ['What happens when water boils', 'The structure of a crystal'], { audience: '13-17', minutes: 3, theme: 'SCIENTIFIC' }),
      uc('biology-anatomy', 'Biology and anatomy', 'Cells, organs and living systems.', 'science',
        ['The pumping cycle of the heart', 'Inside an animal cell'], { audience: '13-17', minutes: 3, theme: 'SCIENTIFIC', defaultTitle: 'The pumping cycle of the heart', note: 'Educational only, never medical advice. Have a subject expert check anatomy.' }),
      uc('earth-space', 'Earth and space', 'Planets, weather and the changing Earth.', 'science',
        ['Why we have seasons', 'How the water cycle works'], { audience: '8-12', minutes: 3, theme: 'STORY_EXPLAINER' }),
      uc('healthcare-education', 'Healthcare education', 'Patient or student education, carefully scoped.', 'science',
        ['How vaccines train the immune system', 'What blood pressure means'], { audience: 'general', minutes: 3, theme: 'SCIENTIFIC', note: 'Educational only, never medical advice. A qualified reviewer must check it.' }),
    ] },
  { id: 'finance', title: 'Finance & Data', h1: 'Make data understandable', icon: 'bars',
    card: 'Turn numbers, processes and relationships into understandable visuals.',
    aliases: ['chart', 'data', 'economics', 'accounting', 'metrics', 'money', 'interest', 'budget', 'kpi'],
    uses: [
      uc('chart-explainer', 'Chart explainer', 'Walk through a chart so the point is obvious.', 'data',
        ['How to read a supply and demand chart', 'What a histogram shows'], { audience: 'general', minutes: 2, theme: 'WHITEBOARD' }),
      uc('economics', 'Economics', 'Core ideas, shown with simple models.', 'data',
        ['Inflation in one minute', 'Opportunity cost with an example'], { audience: 'college', minutes: 2, theme: 'WHITEBOARD' }),
      uc('accounting', 'Accounting', 'Statements and entries made visual.', 'data',
        ['How a double entry works', 'Reading a balance sheet'], { audience: 'college', minutes: 3, theme: 'CLASSROOM' }),
      uc('business-metrics', 'Business metrics', 'Explain KPIs with hypothetical numbers.', 'data',
        ['What churn means and how it is calculated', 'Customer acquisition cost explained'], { audience: 'professional', minutes: 2, theme: 'MINIMAL_MONOCHROME' }),
      uc('financial-literacy', 'Financial literacy', 'Everyday money ideas, no personal advice.', 'data',
        ['Explain compound interest using hypothetical numbers', 'Why starting to save early matters'], { audience: 'general', minutes: 2, theme: 'WHITEBOARD', defaultTitle: 'Compound interest with hypothetical numbers' }),
    ] },
  { id: 'storytelling', title: 'Entertainment & Storytelling', h1: 'Tell stories visually', icon: 'figure',
    card: 'Bring characters, scenes and fictional stories to life.',
    aliases: ['story', 'character', 'animation', 'fiction', 'history', 'world', 'scene', 'robot', 'film'],
    uses: [
      uc('animated-story', 'Animated story', 'A short fictional story with scenes.', 'story',
        ['A lighthouse that learns to talk', 'The race between two paper boats'], { audience: 'general', minutes: 2, theme: 'STORY_EXPLAINER' }),
      uc('character-scene', 'Character scene', 'One scene with characters and actions.', 'story',
        ['A human hands a box to a robot', 'Two friends carry a table through a door'],
        { audience: 'general', minutes: 1, theme: 'STORY_EXPLAINER', exampleIds: ['pa03-handover', 'pa03-actions'], defaultTitle: 'A human hands a box to a robot' }),
      uc('fictional-short', 'Fictional short', 'A very short piece with a beginning and an end.', 'story',
        ['The last bus home', 'A letter that never arrives'], { audience: 'general', minutes: 1, theme: 'STORY_EXPLAINER' }),
      uc('historical-story', 'Historical story', 'A story grounded in supplied history.', 'story',
        ['A day in an ancient marketplace', 'How a stepwell was built'], { audience: 'general', minutes: 2, theme: 'STORY_EXPLAINER', note: 'Facts come only from sources you supply; the scene is labelled as a retelling.' }),
      uc('virtual-world', 'Virtual world', 'A place to walk through and look around.', 'story',
        ['Two rooms joined by a door', 'A quiet workshop'], { audience: 'general', minutes: 2, theme: 'STORY_EXPLAINER', exampleIds: ['two-rooms', 'x-workshop'] }),
    ] },
  { id: 'industrial', title: 'Product & Industrial Demos', h1: 'Show products in action', icon: 'cube',
    card: 'Demonstrate assemblies, mechanisms and industrial workflows.',
    aliases: ['assembly', 'factory', 'maintenance', 'operation', '3d', 'product demo', 'industrial', 'valve', 'workshop'],
    uses: [
      uc('assembly', 'Assembly', 'Show how parts go together.', 'industrial',
        ['Assemble a simple gear mechanism', 'Fit a valve to a pipe'], { audience: 'professional', minutes: 2, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['pro01-dev-valve'], defaultTitle: 'Assemble a simple gear mechanism' }),
      uc('product-operation', 'Product operation', 'How a product works when you use it.', 'industrial',
        ['How a hand pump works', 'What happens when you press the button'], { audience: 'general', minutes: 2, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['pro-a-live'] }),
      uc('maintenance', 'Maintenance', 'Inspection and service steps.', 'industrial',
        ['Checking a valve for leaks', 'Replacing a belt'], { audience: 'professional', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['pro01-dev-valve'], note: 'Educational explanation; follow the manufacturer’s manual for real work.' }),
      uc('factory-workflow', 'Factory workflow', 'How material moves through a process.', 'industrial',
        ['From raw sheet to finished part', 'A packing line, step by step'], { audience: 'professional', minutes: 3, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['x-workshop'] }),
      uc('3d-product-showcase', '3D product showcase', 'Look around a product in 3D.', 'industrial',
        ['A guided look around a gearbox', 'A product turntable with labelled parts'], { audience: 'general', minutes: 1, theme: 'TECHNICAL_CUTAWAY', exampleIds: ['ad03-ad04'] }),
    ] },
]);

/** Role shortcuts: starting points into the same categories, never a second selection. */
export const ROLES = Object.freeze([
  { id: 'educator', heading: 'Visual teaching for educators', label: 'I’m an educator', blurb: 'Lessons, exam preparation and course modules.', internal: ['coaching', 'lecturer', 'edtech', 'university'],
    picks: ['education/exam-preparation', 'education/classroom-lesson', 'education/course-module', 'engineering/software-algorithm'] },
  { id: 'creator', heading: 'Visual stories for creators', label: 'I’m a creator', blurb: 'Explainers, Reels and stories for your audience.', internal: ['youtube', 'video'],
    picks: ['content/youtube-explainer', 'content/reel-short', 'content/news-explainer', 'storytelling/animated-story'] },
  { id: 'student', heading: 'Understand it, then show it', label: 'I’m a student', blurb: 'Understand a concept or present a project.', internal: ['school'],
    picks: ['education/concept-explainer', 'education/student-project', 'science/physics', 'education/interactive-quiz'] },
  { id: 'team', heading: 'Visual content for your team', label: 'I’m building for a team', blurb: 'Training, product demos and customer explainers.', internal: ['eng-training', 'tech-course'],
    picks: ['training/equipment-operation', 'training/onboarding', 'business/product-promo', 'industrial/assembly'] },
]);

/** Launch audiences (H04): entry defaults only; presentation is the role shortcut above. */
export const AUDIENCE_ENTRIES = Object.freeze([
  ['Independent coaching institutes', 'education/exam-preparation'], ['Technical course creators', 'education/course-module'],
  ['EdTech teams', 'education/classroom-lesson'], ['Engineering training companies', 'training/equipment-operation'],
  ['Educational YouTubers', 'content/youtube-explainer'], ['College lecturers', 'education/classroom-lesson'],
  ['School students', 'education/concept-explainer'], ['General video creators', 'content/reel-short'],
  ['Agencies and business teams', 'business/product-promo'], ['News and explainer creators', 'content/news-explainer'],
]);

// ---- Create video catalog (Creator 01 / C01B). Looks are data in looks.mjs. -----------------------------------------------------
// Purpose, template (narrative), look (visual theme) and format are separate choices. Every template points at an
// existing category/use, so older drafts and routes keep working. A look is `ready: false` until its recipe renders
// real frames; the UI must label it a draft and never show a mock preview. Looks are not the authoring THEMES hints.

export const PURPOSES = Object.freeze([
  { id: 'creator', label: 'Creator', examples: 'Stories, news, history', goals: ['story', 'news', 'history'] },
  { id: 'business', label: 'Business', examples: 'Product, sales, HR', goals: ['launch', 'sales', 'onboarding'] },
  { id: 'education', label: 'Education', examples: 'Class, course', goals: ['lesson', 'course', 'data'] },
]);

export const FORMATS = Object.freeze([
  { id: '16:9', label: 'YouTube video 16:9', view: [1280, 720] },
  { id: '9:16', label: 'Shorts and Reels 9:16', view: [720, 1280] },
]);

const tpl = (id, purposeId, goalId, displayName, description, route, defaultThemeId, sceneRecipeIds, extra = {}) => Object.freeze({
  id, version: 1, purposeIds: [purposeId], goalId, displayName, description, route, defaultThemeId,
  excludedThemeIds: extra.excludedThemeIds ?? [], sceneRecipeIds, requiredSlots: ['script', ...(extra.required ?? [])],
  optionalSlots: extra.optional ?? [], requiredCapabilities: [], previewAssetId: null,
  defaults: Object.freeze({ aspect: '16:9', minutes: 0.75 }),
});
export const TEMPLATES = Object.freeze([
  tpl('illustrated-story', 'creator', 'story', 'Illustrated story', 'A short story told with places and characters.', 'storytelling/animated-story', 'editorial-cartoon', ['hook', 'setting', 'action', 'consequence', 'closing']),
  tpl('news-explainer', 'creator', 'news', 'News explainer', 'An event explained from the evidence you supply.', 'content/news-explainer', 'editorial-cartoon', ['event', 'context', 'evidence', 'conclusion'], { required: ['sources'], optional: ['map', 'timeline'] }),
  tpl('history-explainer', 'creator', 'history', 'History explainer', 'Context, events in order and a takeaway.', 'storytelling/historical-story', 'editorial-cartoon', ['context', 'beat', 'takeaway'], { optional: ['sources', 'map', 'timeline'] }),
  tpl('product-launch', 'business', 'launch', 'Product launch', 'Problem, product, benefit and call to action.', 'business/product-promo', 'product-showcase', ['problem', 'product', 'benefits', 'cta'], { optional: ['product', 'cta', 'logo'] }),
  tpl('sales-explainer', 'business', 'sales', 'Sales explainer', 'Need, solution, example and next step.', 'business/customer-explainer', 'product-showcase', ['need', 'solution', 'example', 'next'], { optional: ['product', 'cta', 'chart'] }),
  tpl('hr-onboarding', 'business', 'onboarding', 'HR onboarding', 'Welcome, steps, contacts and recap.', 'training/onboarding', 'editorial-cartoon', ['welcome', 'steps', 'contact', 'recap'], { optional: ['logo'] }),
  tpl('class-lesson', 'education', 'lesson', 'Class lesson', 'Objective, explanation, worked example and recap.', 'education/classroom-lesson', 'whiteboard', ['objective', 'explanation', 'example', 'recap'], { optional: ['objective'] }),
  tpl('course-explainer', 'education', 'course', 'Course explainer', 'Concept, steps, example and takeaway.', 'education/course-module', 'whiteboard', ['concept', 'steps', 'example', 'takeaway'], { optional: ['objective'] }),
  tpl('data-explainer', 'education', 'data', 'Data or science explainer', 'A question, sourced evidence and what it means.', 'education/concept-explainer', 'editorial-cartoon', ['question', 'evidence', 'reading', 'takeaway'], { optional: ['chart', 'sources'] }),
]);

export const findTemplate = (id) => TEMPLATES.find((t) => t.id === id) ?? null;
export const findLook = (id) => LOOKS.find((l) => l.id === id) ?? null;
/** Compatibility is derived from the data, so a new look needs no change to a template or the editor. */
export function isCompatible(template, look) {
  return !!template && !!look && !template.excludedThemeIds.includes(look.id)
    && (look.purposeIds === '*' || template.purposeIds.some((p) => look.purposeIds.includes(p)))
    && template.requiredCapabilities.every((c) => look.providedCapabilities.includes(c));
}
export const looksFor = (templateId) => LOOKS.filter((l) => isCompatible(findTemplate(templateId), l));
export const templatesFor = (purposeId) => TEMPLATES.filter((t) => t.purposeIds.includes(purposeId));
export const templateForRoute = (catId, useId) => TEMPLATES.find((t) => t.route === `${catId}/${useId}`) ?? null;

/**
 * Resolve a selection into pinned versions and tokens. Precedence: look tokens, then user overrides (known token names
 * with a #RRGGBB value only). Script and facts are never part of this. An invalid choice is reported, never swapped silently.
 */
export function resolveSelection({ templateId, themeId, aspect, overrides } = {}) {
  const template = findTemplate(templateId);
  if (!template) return { ok: false, diagnostics: ['Choose what you want to make.'] };
  const theme = findLook(themeId ?? template.defaultThemeId);
  const format = FORMATS.find((f) => f.id === (aspect ?? template.defaults.aspect));
  const diagnostics = [];
  if (!isCompatible(template, theme)) diagnostics.push(`That look is not available for ${template.displayName}. Use ${findLook(template.defaultThemeId).displayName} instead.`);
  if (!format || (theme && !theme.supportedLayouts.includes(format.id))) diagnostics.push('That shape is not available for this look. Use 16:9 instead.');
  if (diagnostics.length) return { ok: false, template, diagnostics };
  const tokens = { ...theme.tokenSet };
  for (const [k, v] of Object.entries(overrides ?? {})) if (Object.hasOwn(tokens, k) && /^#[0-9a-f]{6}$/i.test(v)) tokens[k] = v;
  return { ok: true, template, theme, format, tokens, diagnostics };
}

// ---- lookups and validation --------------------------------------------------------------------

export const findCategory = (id) => CATEGORIES.find((c) => c.id === id) ?? null;
export const findUse = (catId, useId) => findCategory(catId)?.uses.find((u) => u.id === useId) ?? null;
export const allUses = () => CATEGORIES.flatMap((c) => c.uses.map((u) => ({ category: c, use: u })));
export const audienceById = (id) => AUDIENCES.find((a) => a.id === id) ?? AUDIENCES.find((a) => a.id === 'general');
export const pathFor = (catId, useId) => `/create/${catId}${useId ? `/${useId}` : ''}`;

/** Search by title, description, intents and aliases. Empty query returns every category. */
export function searchCategories(query) {
  const words = String(query ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.length === 0) return CATEGORIES.slice();
  const score = (c) => {
    const hay = [c.title, c.card, ...c.aliases, ...c.uses.flatMap((u) => [u.title, u.description, ...u.intents])].join(' ').toLowerCase();
    return words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0);
  };
  return CATEGORIES.map((c) => [c, score(c)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

/** Registry self-check used by tests and a startup assertion: unique stable slugs, resolvable references. */
export function validateRegistry() {
  const errors = [];
  const slug = /^[a-z0-9][a-z0-9-]{1,40}$/;
  const catIds = new Set();
  for (const c of CATEGORIES) {
    if (!slug.test(c.id) || catIds.has(c.id)) errors.push(`bad or duplicate category id ${c.id}`);
    catIds.add(c.id);
    if (c.uses.length === 0) errors.push(`${c.id} has no use cases`);
    const useIds = new Set();
    for (const u of c.uses) {
      if (!slug.test(u.id) || useIds.has(u.id)) errors.push(`bad or duplicate use case ${c.id}/${u.id}`);
      useIds.add(u.id);
      if (!FAMILIES[u.family]) errors.push(`${c.id}/${u.id}: unknown family ${u.family}`);
      if (u.intents.length < 2) errors.push(`${c.id}/${u.id}: needs at least two suggested prompts`);
      if (u.audience && !AUDIENCES.some((a) => a.id === u.audience)) errors.push(`${c.id}/${u.id}: unknown audience`);
      if (u.theme && !THEMES.some((t) => t.id === u.theme)) errors.push(`${c.id}/${u.id}: unknown theme`);
      if (u.output && !OUTPUTS.some((o) => o.id === u.output)) errors.push(`${c.id}/${u.id}: unknown output`);
      if (u.minutes && !DURATIONS.some((d) => d.id === u.minutes)) errors.push(`${c.id}/${u.id}: unsupported duration`);
    }
  }
  for (const t of TEMPLATES) {
    const [c, u] = t.route.split('/');
    if (!findUse(c, u)) errors.push(`template ${t.id}: unknown route ${t.route}`);
    if (!isCompatible(t, findLook(t.defaultThemeId))) errors.push(`template ${t.id}: default look is not compatible`);
    for (const p of t.purposeIds) if (!PURPOSES.some((x) => x.id === p && x.goals.includes(t.goalId))) errors.push(`template ${t.id}: unknown goal`);
  }
  const lookIds = new Set();
  for (const l of LOOKS) {
    if (!slug.test(l.id) || lookIds.has(l.id) || !Number.isInteger(l.version)) errors.push(`bad or duplicate look ${l.id}`);
    lookIds.add(l.id);
    for (const [k, v] of Object.entries(l.tokenSet)) if (!/^#[0-9a-f]{6}$/i.test(v)) errors.push(`look ${l.id}: bad token ${k}`);
    for (const f of l.supportedLayouts) if (!FORMATS.some((x) => x.id === f)) errors.push(`look ${l.id}: unknown format ${f}`);
  }
  for (const r of ROLES) for (const p of r.picks) { const [c, u] = p.split('/'); if (!findUse(c, u)) errors.push(`role ${r.id}: unknown ${p}`); }
  for (const [, p] of AUDIENCE_ENTRIES) { const [c, u] = p.split('/'); if (!findUse(c, u)) errors.push(`audience entry: unknown ${p}`); }
  return errors;
}
