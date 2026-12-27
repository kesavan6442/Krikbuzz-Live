// Decorative layered royal-blue wave anchored cleanly at the bottom of the app
export default function BottomWave() {
  return (
    <div className="kb-bottom-wave" aria-hidden="true">
      <svg
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M0,48 C240,104 480,0 760,54 C1020,104 1240,18 1440,56 L1440,120 L0,120 Z"
          fill="#60a5fa"
          fillOpacity="0.6"
        />
        <path
          d="M0,66 C220,26 500,112 820,60 C1090,16 1270,86 1440,48 L1440,120 L0,120 Z"
          fill="#1d6fff"
        />
        <path
          d="M0,88 C280,120 560,44 900,88 C1140,118 1310,64 1440,80 L1440,120 L0,120 Z"
          fill="#0a3fa8"
        />
      </svg>
    </div>
  );
}
