module.exports = {
  '*.{js,jsx,ts,tsx}': ['prettier --write', 'eslint'],
  '!(*.{js,jsx,ts,tsx})': 'prettier --write --ignore-unknown'
};
