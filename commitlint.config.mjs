/** Commit messages decide the next version and fill the changelog. */
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // Dependabot lists long links there.
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
  },
};
