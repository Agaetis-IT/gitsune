/**
 * The splash screen leaves with a short fade: `leave` adds the class that starts it and
 * resolves once it is over (or after `timeout` ms, when no transition runs, e.g. with reduced
 * motion or in a test).
 */
export function leave(element: HTMLElement, timeout = 300): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      element.removeEventListener("transitionend", finish);
      resolve();
    };
    const timer = setTimeout(finish, timeout);
    element.addEventListener("transitionend", finish);
    element.classList.add("splash-leaving");
  });
}
