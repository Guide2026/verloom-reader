/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['-apple-system', 'BlinkMacSystemFont', '"PingFang SC"', '"Hiragino Sans GB"', '"Microsoft YaHei"', 'sans-serif'],
        serif: ['"Songti SC"', '"Noto Serif SC"', '"STSong"', '"SimSun"', 'Georgia', 'serif'],
        kai: ['"Kaiti SC"', '"STKaiti"', '"KaiTi"', 'serif']
      }
    }
  },
  plugins: []
}
