// Also embedded in the two sandboxed desktop panels.
function askFocusCredit(doc, title, duration, subscribe) {
  const dialog = doc.createElement("dialog");
  dialog.setAttribute("aria-label", "自由专注时间归属");
  dialog.style.cssText = "max-width:min(340px,90vw);box-sizing:border-box;padding:16px;border:1px solid #8886;border-radius:10px;background:Canvas;color:CanvasText;font:inherit";
  const question = doc.createElement("p");
  question.textContent = `这段自由专注的 ${duration} 是否计入「${title}」？`;
  question.style.cssText = "margin:0 0 14px;overflow-wrap:anywhere";
  dialog.appendChild(question);
  return new Promise(resolve => {
    let choice = null;
    for (const [label, value] of [["计入新任务", true], ["保留为自由专注", false], ["取消切换", null]]) {
      const button = doc.createElement("button");
      button.textContent = label;
      button.style.cssText = "font:inherit;padding:5px 8px;margin:2px;border:1px solid #8886;border-radius:6px;cursor:pointer";
      button.onclick = () => { choice = value; dialog.close(); };
      dialog.appendChild(button);
    }
    const unsubscribe = subscribe?.(() => dialog.close());
    dialog.addEventListener("close", () => {
      unsubscribe?.();
      dialog.remove();
      resolve(choice);
    }, { once: true });
    doc.body.appendChild(dialog);
    dialog.showModal();
  });
}
module.exports = { askFocusCredit };
