css`.a { color: color-mix(in srgb, red, blue); }`; // expect
css`.a:has(.b) { color: red; }`; // expect
css`.a { height: 100dvh; }`; // expect
css`.a { opacity: 1; scale: 0.8; }`; // expect

css`.a { height: 100vh; inset: 0; display: grid; gap: 8px; transform: scale(1); }`;
