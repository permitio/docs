import type { ReactNode } from "react";
import type { Props } from "@theme/Icon/DarkMode";

// Permit artwork for the colour-mode toggle. `props` carries upstream's
// className (toggleIcon + light/dark choice) and aria-hidden, so the toggle
// shows exactly one icon per data-theme-choice (light, dark or system).
export default function IconDarkMode(props: Props): ReactNode {
  return (
    <svg
      {...props}
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M9.48522 1.68164C8.26441 2.82232 7.5013 4.44667 7.5013 6.24925C7.5013 9.70101 10.2996 12.4993 13.7513 12.4993C15.5539 12.4993 17.1782 11.7362 18.3189 10.5153C18.0524 14.8773 14.4304 18.3326 10.0013 18.3326C5.39893 18.3326 1.66797 14.6016 1.66797 9.99926C1.66797 5.57021 5.12321 1.94817 9.48522 1.68164Z"
        fill="currentColor"
      />
    </svg>
  );
}
