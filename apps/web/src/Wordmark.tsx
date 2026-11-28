// The Offerlane wordmark (Branding/offerlane-wordmark-*.svg): the two-lane mark, inline so there is no extra request and the
// CSP stays strict, plus "offerlane" as text. Lane colours switch with the theme through CSS (styles.css .mark).
export function Wordmark() {
  return (
    <span className="wordmark" role="img" aria-label="Offerlane">
      <svg className="mark" viewBox="255 271.5 524 524" width="26" height="26" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="ol-mg1" gradientUnits="userSpaceOnUse" x1="290" y1="720" x2="730" y2="340">
            <stop className="a" offset="0" /><stop className="b" offset="0.55" /><stop className="c" offset="1" />
          </linearGradient>
          <linearGradient id="ol-mg2" gradientUnits="userSpaceOnUse" x1="370" y1="750" x2="650" y2="460">
            <stop className="d" offset="0" /><stop className="e" offset="1" />
          </linearGradient>
        </defs>
        <path d="M 300 700 C 300 520 420 420 640 372" fill="none" stroke="url(#ol-mg1)" strokeWidth="56" strokeLinecap="round" />
        <path d="M 380 740 C 380 600 470 520 640 470" fill="none" stroke="url(#ol-mg2)" strokeWidth="34" strokeLinecap="round" opacity="0.95" />
        <circle className="dot" cx="716" cy="356" r="46" />
      </svg>
      <span aria-hidden="true">offerlane</span>
    </span>
  );
}
