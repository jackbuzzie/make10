# make10

**▶ Play:** https://make10game.com/

Use all four digits to make 10 | a new game every day.
A timed daily puzzle with shareable results, or unlimited play.

- **Difficulty:** Easy (digits in any order) or Hard (digits in the order given)
- **Operators:** Simple (+ − × ÷ and brackets) or Advanced (adds powers, square roots and factorials)
- **Joining:** optionally put digits side by side (1 and 2 make 12)
- **Daily:** one carriage a day for everyone, resetting at midnight Sydney time. Solve it, then play again to find more answers. Past days are in the archive.

Part of [jackbuzzie's quizzes](https://jackbuzzie.com/quizzes/). Shared code (`site.js`: feedback, Ko-fi button, analytics) is loaded from the quizzes site.

Code: `index.html` (page), `style.css` (look), `engine.js` (solver and daily carriage; also used by `tools/` and the stats worker), `app.js` (everything you tap), `worker/` (stats and sync server), `tools/build-archive.js` (builds the archive pages when the site is published).
