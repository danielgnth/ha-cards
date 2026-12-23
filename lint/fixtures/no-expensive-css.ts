css`.a { backdrop-filter: blur(4px); }`; // expect
css`.a { box-shadow: 0 0 4px red; }`; // expect
css`.a { transition: all 1s; }`; // expect
css`.a { transition: opacity 1s, height 1s; }`; // expect

css`.a { transition: opacity 120ms, transform 120ms; }`;
