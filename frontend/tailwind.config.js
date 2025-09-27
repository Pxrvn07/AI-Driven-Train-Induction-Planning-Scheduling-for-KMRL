/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        kmrl: {
          primary: '#003366', // Dark blue
          secondary: '#0066CC', // Medium blue
          accent: '#00AEEF', // Light blue
          gray: '#F5F5F5', // Light gray
          dark: '#1A1A1A', // Dark gray
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
