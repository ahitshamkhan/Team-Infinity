import { emitKeypressEvents } from "node:readline";
import type { WriteStream } from "node:tty";
import { PASSWORD_MAX, PASSWORD_MIN } from "../../src/lib/password-rules";

/** No echo, masks, command arguments, environment input or redirected streams. */
export function readHiddenPassword(
  prompt: string,
  input: NodeJS.ReadableStream & {
    isTTY: boolean;
    isRaw: boolean;
    isPaused(): boolean;
    setRawMode(mode: boolean): unknown;
  } = process.stdin,
  output: Pick<WriteStream, "isTTY" | "write"> = process.stdout,
): Promise<string> {
  if (!input.isTTY || !output.isTTY)
    return Promise.reject(
      new Error("Password entry requires an interactive terminal."),
    );
  return new Promise((resolve, reject) => {
    let value = "";
    const wasRaw = input.isRaw;
    const wasPaused = input.isPaused();
    function finish(error?: Error) {
      input.removeListener("keypress", onKey);
      input.removeListener("end", onEnd);
      input.removeListener("error", onError);
      process.removeListener("SIGTERM", onEnd);
      process.removeListener("SIGINT", onEnd);
      input.setRawMode(wasRaw);
      if (wasPaused) input.pause();
      output.write("\n");
      const result = value;
      value = "";
      if (error) reject(error);
      else resolve(result);
    }
    function onEnd() {
      finish(new Error("Password entry cancelled."));
    }
    function onError() {
      finish(new Error("Password input failed."));
    }
    function onKey(
      text: string | undefined,
      key: { name?: string; ctrl?: boolean; meta?: boolean },
    ) {
      if (key.ctrl && ["c", "d", "z"].includes(key.name ?? "")) return onEnd();
      if (key.name === "return" || key.name === "enter") return finish();
      if (key.name === "backspace") {
        value = Array.from(value).slice(0, -1).join("");
        return;
      }
      if (text && !key.ctrl && !key.meta && !/[\x00-\x1f\x7f]/.test(text)) {
        if (value.length + text.length > PASSWORD_MAX)
          return finish(
            new Error(
              `Password must be between ${PASSWORD_MIN} and ${PASSWORD_MAX} characters`,
            ),
          );
        value += text;
      }
    }
    emitKeypressEvents(input);
    input.setRawMode(true);
    input.on("keypress", onKey);
    input.once("end", onEnd);
    input.once("error", onError);
    process.once("SIGTERM", onEnd);
    process.once("SIGINT", onEnd);
    input.resume();
    output.write(prompt);
  });
}
