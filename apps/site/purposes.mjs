// The nine purpose cards on the main page and the starter each one opens in Quick Create.
// Route ids are the existing /create/<id> categories. Every purpose maps to an existing Create video template; the
// starter text is an editable example written for this page, not a claim that anything has been generated.
// Examples for health and finance are general teaching statements; the person making the video supplies and checks facts.

export const PURPOSE_CARDS = Object.freeze([
  { id: 'education', title: 'Education & Teaching', card: 'Explain a lesson with pictures and animation.', make: 'Let’s make a lesson', templateId: 'class-lesson',
    exampleTitle: 'Explain Pythagoras with animated squares',
    example: 'Pythagoras’ theorem says that in a right triangle, the square on the longest side equals the sum of the squares on the other two sides. If the two shorter sides are 3 and 4, their squares are 9 and 16. Add them and you get 25. The square root of 25 is 5, so the longest side is 5. That is why a triangle with sides 3, 4 and 5 always has a right angle.' },
  { id: 'content', title: 'Content Creation', card: 'Make a video for YouTube, Instagram or your audience.', make: 'Let’s make a video for your audience', templateId: 'illustrated-story',
    exampleTitle: 'How metro trains work in 45 seconds',
    example: 'A metro train takes its power from a wire above it or a rail beside it. An electric motor turns the wheels. Signals tell the driver when it is safe to go. At the station the doors open, people step out and in, and the train moves on.' },
  { id: 'business', title: 'Business & Marketing', card: 'Show people what your business or product does.', make: 'Let’s explain your product', templateId: 'product-launch',
    exampleTitle: 'A short fictional thermostat demonstration',
    example: 'Meet Calm, a fictional smart thermostat. Many homes waste energy heating rooms nobody is using. Calm learns when you are at home and lowers the heat when you are out. You can change the temperature from your phone. Try it for a week and compare your bill.' },
  { id: 'training', title: 'Corporate Training', card: 'Show people how to do a task at work.', make: 'Let’s make a training video', templateId: 'hr-onboarding',
    exampleTitle: 'A new employee’s first week',
    example: 'Welcome to your first week. On day one, meet your team and collect your equipment. On day two, learn how to book time off and how to report a problem. Midweek, work alongside a colleague on a real task. On Friday, review the week with your manager and choose one goal for next week.' },
  { id: 'engineering', title: 'Engineering & Technology', card: 'Show how machines and technology work.', make: 'Let’s explain how something works', templateId: 'course-explainer',
    exampleTitle: 'Crank-slider movement',
    example: 'A crank is an arm that turns around a fixed point. A rod joins the end of the crank to a slider. As the crank turns in a circle, the slider is pushed forward and pulled back along a straight line. This changes round motion into back-and-forth motion, as in a piston engine.',
    limit: 'Your story can become an illustrated 2D video or a 3D video of one approved part. A moving multi-part 3D machine is not made from your words yet; finished demonstrations are further down this page.' },
  { id: 'science', title: 'Science & Healthcare', card: 'Explain science, the human body and how things work.', make: 'Let’s explain some science', templateId: 'data-explainer',
    exampleTitle: 'What happens when water boils',
    example: 'Heat makes water molecules move faster. At sea level, water boils at 100 degrees Celsius. Bubbles of vapour form inside the liquid and rise to the surface. The water changes from liquid to gas and escapes into the air.',
    limit: 'Vession does not check facts. For health topics, use and cite information you can support.' },
  { id: 'finance', title: 'Finance & Data', card: 'Explain numbers, charts and financial ideas.', make: 'Let’s explain numbers and ideas', templateId: 'data-explainer',
    exampleTitle: 'How to read a supply and demand chart',
    example: 'On a supply and demand chart, the horizontal axis shows quantity and the vertical axis shows price. The demand line slopes down: when the price is lower, people want to buy more. The supply line slopes up: when the price is higher, sellers want to sell more. The price where the two lines cross is the market price.',
    limit: 'Vession does not check facts or draw your data. Use only figures you can support.' },
  { id: 'storytelling', title: 'Entertainment & Storytelling', card: 'Bring a story and its characters to life.', make: 'Let’s tell a story', templateId: 'illustrated-story',
    exampleTitle: 'A lighthouse that learns to talk',
    example: 'High on a rocky shore stood a lighthouse that had never spoken. One stormy night a small boat lost its way. The lighthouse took a deep breath and called out, “This way!” The boat turned toward the light and reached the harbour safely.' },
  { id: 'industrial', title: 'Product & Industrial Demos', card: 'Show how a product, machine or assembly works.', make: 'Let’s show how a product works', templateId: 'course-explainer',
    exampleTitle: 'Assemble a simple gear mechanism',
    example: 'Place the first gear on the left shaft. Place the second gear on the right shaft so that their teeth mesh. Turn the first gear clockwise and the second gear turns anticlockwise. A small gear driving a larger gear turns it more slowly but with more force.',
    limit: 'Your story can become an illustrated 2D video or a 3D video of one approved part. A moving 3D assembly is not made from your words yet.' },
]);

export const findPurpose = (id) => PURPOSE_CARDS.find((p) => p.id === id) ?? null;

// Finished 3D mechanism demonstrations that already compile and export through the Console. They are played and exported
// unchanged (never called "your video" with edited content). A starter is offered only when its source file exists on the
// computer running Vession; otherwise it is listed as unavailable. 2.5D and Hybrid starters: none compile today.
export const MACHINE_STARTERS = Object.freeze([
  { id: 'crank-slider', ref: 'local/a06-crank-slider', title: 'Crank and slider', purposes: ['engineering', 'industrial'] },
  { id: 'compressor', ref: 'local/compressor-demo', title: 'How a piston compressor turns rotation into airflow', purposes: ['engineering', 'industrial'] },
  { id: 'workstation', ref: 'local/workstation-demo', title: 'How one motor drives a gearbox, a conveyor and a press', purposes: ['engineering', 'industrial'] },
]);
export const startersFor = (purposeId) => MACHINE_STARTERS.filter((m) => m.purposes.includes(purposeId));

/** Whether a lesson source carries narration or audio. Silent unless it says otherwise. */
export function soundOf(lesson) {
  const n = lesson?.narration;
  const narrated = Array.isArray(n) ? n.length > 0 : !!n && typeof n === 'object' && Object.keys(n).length > 0;
  const audio = Array.isArray(lesson?.assets) && lesson.assets.some((a) => /audio/i.test(`${a?.kind ?? ''} ${a?.mime ?? ''}`));
  return { narrated, audio, any: narrated || audio };
}
