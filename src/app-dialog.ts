/** Small modal dialogs of the Android app (native-export.ts, native-share.ts). */

export function dialogButton(text: string, className = ''): HTMLButtonElement {
  return Object.assign(document.createElement('button'), { type: 'button', className: `button ${className}`, textContent: text });
}

export interface AppDialog {
  dialog: HTMLDialogElement;
  status: HTMLParagraphElement;
  /** Opens the dialog and resolves once it is closed, also by the back button (main.ts). */
  shown: () => Promise<void>;
}

export function appDialog(title: string, text: string, buttons: HTMLButtonElement[]): AppDialog {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'app-dialog card' });
  const heading = Object.assign(document.createElement('h2'), { textContent: title });
  const status = Object.assign(document.createElement('p'), { className: 'hint', textContent: text, role: 'status' });
  const actions = Object.assign(document.createElement('div'), { className: 'actions' });
  actions.append(...buttons);
  dialog.append(heading, status, actions);
  const shown = () =>
    new Promise<void>((resolve) => {
      document.body.append(dialog);
      dialog.addEventListener(
        'close',
        () => {
          dialog.remove();
          resolve();
        },
        { once: true },
      );
      dialog.showModal();
    });
  return { dialog, status, shown };
}
