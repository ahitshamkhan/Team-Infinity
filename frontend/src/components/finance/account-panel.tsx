"use client";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  Loader2,
  LockKeyhole,
  LogOut,
  Palette,
} from "lucide-react";
import { api } from "@/lib/api";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/lib/password-rules";
import type { SelfView } from "@/lib/contracts";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Avatar, Badge, Field, IconBadge, Panel } from "./primitives";
import { useTheme } from "./theme-provider";
import { ThemeDialog } from "./theme-picker";
import { themeName } from "@/lib/theme";

const ACCEPTED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 300 * 1024;
const TARGET_SIZE = 256;

async function loadImageSource(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      cleanup: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () =>
        reject(new Error("Could not read the selected image."));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: "image/webp" | "image/jpeg",
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not encode the image."));
          return;
        }
        resolve(blob);
      },
      mime,
      quality,
    );
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () =>
      reject(new Error("Could not read the processed image."));
    reader.readAsDataURL(blob);
  });
  const comma = dataUrl.indexOf(",");
  if (comma === -1) throw new Error("Could not encode the image.");
  return dataUrl.slice(comma + 1);
}

async function prepareAvatarPayload(file: File): Promise<{
  image: string;
  mime: "image/webp" | "image/jpeg";
}> {
  const loaded = await loadImageSource(file);
  try {
    const side = Math.min(loaded.width, loaded.height);
    if (side <= 0) throw new Error("Invalid image dimensions.");
    const sx = Math.floor((loaded.width - side) / 2);
    const sy = Math.floor((loaded.height - side) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not available in this browser.");
    ctx.drawImage(
      loaded.source,
      sx,
      sy,
      side,
      side,
      0,
      0,
      TARGET_SIZE,
      TARGET_SIZE,
    );

    let mime: "image/webp" | "image/jpeg" = "image/webp";
    let blob = await canvasToBlob(canvas, mime, 0.85);
    if (blob.type !== "image/webp") {
      mime = "image/jpeg";
      blob = await canvasToBlob(canvas, mime, 0.85);
    }
    if (blob.size > MAX_OUTPUT_BYTES) {
      blob = await canvasToBlob(canvas, mime, 0.6);
    }
    if (blob.size > MAX_OUTPUT_BYTES) {
      throw new Error("Processed photo exceeds 300 KB. Try another image.");
    }
    return { image: await blobToBase64(blob), mime };
  } finally {
    loaded.cleanup();
  }
}

export function AccountPanel({
  profile,
  preview,
  onRefresh,
  onLogout,
}: {
  profile: SelfView;
  preview: boolean;
  onRefresh?: () => void;
  onLogout?: () => void;
}) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { saved: savedTheme } = useTheme();
  const [themeOpen, setThemeOpen] = useState(false);
  const hasPhoto = Boolean(profile.avatar_url);
  const photoBusy = uploading || removing;

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || preview) return;
    setPhotoError("");
    if (!ACCEPTED_TYPES.has(file.type)) {
      setPhotoError("Please choose a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setPhotoError("Please choose an image that is 5 MB or smaller.");
      return;
    }
    setUploading(true);
    try {
      const payload = await prepareAvatarPayload(file);
      await api("/me/avatar", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      onRefresh?.();
    } catch (err) {
      setPhotoError((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function removePhoto() {
    if (preview) return;
    setPhotoError("");
    setRemoving(true);
    try {
      await api("/me/avatar", { method: "DELETE" });
      setConfirmRemove(false);
      onRefresh?.();
    } catch (err) {
      setConfirmRemove(false);
      setPhotoError((err as Error).message);
    } finally {
      setRemoving(false);
    }
  }
  async function change(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get("new_password") !== f.get("confirm")) {
      setMessage("The new passwords do not match.");
      return;
    }
    await action("/auth/password/change", {
      current_password: f.get("current_password"),
      new_password: f.get("new_password"),
    });
  }
  async function action(path: string, body: unknown) {
    setMessage("");
    if (preview) {
      setMessage("Preview only. No password or session was changed.");
      return;
    }
    setBusy(true);
    try {
      await api(path, { method: "POST", body: JSON.stringify(body) });
      window.dispatchEvent(new Event("portal:unauthorized"));
      router.replace("/login");
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(260px,360px)_minmax(0,1fr)]">
      <div className="grid min-w-0 gap-6">
        <Panel
          title="Profile photo"
          description="JPG, PNG or WebP. Everyone signed in to the portal can see it."
        >
          <div className="grid gap-4 px-6 pb-6">
            <div className="flex justify-center">
              <Avatar name={profile.name} size={96} src={profile.avatar_url} />
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleFileChange}
            />
            <div className="flex flex-wrap justify-center gap-2.5">
              <Button
                type="button"
                disabled={preview || busy || photoBusy}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? (
                  <>
                    <Loader2 aria-hidden className="size-4 animate-spin" />
                    Uploading…
                  </>
                ) : hasPhoto ? (
                  "Change photo"
                ) : (
                  "Upload photo"
                )}
              </Button>
              {hasPhoto && (
                <Button
                  type="button"
                  variant="outline"
                  className="border-destructive text-destructive hover:bg-soft-red"
                  disabled={preview || busy || photoBusy}
                  onClick={() => setConfirmRemove(true)}
                >
                  Remove photo
                </Button>
              )}
            </div>
            {preview && (
              <p className="text-center text-xs font-semibold text-muted-foreground">
                Not available in preview
              </p>
            )}
            {photoError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl bg-soft-red p-4 text-sm font-semibold text-soft-red-ink"
              >
                <CircleAlert
                  aria-hidden
                  className="mt-px size-[18px] shrink-0"
                />
                <p className="min-w-0 break-words">{photoError}</p>
              </div>
            )}
          </div>
        </Panel>
        <Panel
          title="Account information"
          description="Your identity and workspace access."
        >
          <div className="flex justify-center px-6 pb-4">
            <Avatar name={profile.name} size={104} src={profile.avatar_url} />
          </div>
          <dl className="grid gap-4 px-6 pb-7 text-center">
            {Object.entries({
              Name: profile.name,
              Email: profile.email,
              Access:
                profile.role === "admin"
                  ? "FYP Lead"
                  : profile.admin_role === "group"
                    ? "Group admin"
                    : "Read only member",
              "Linked member": profile.member_id || "Not yet linked",
            }).map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-semibold text-muted-foreground">
                  {label}
                </dt>
                <dd
                  className={`mt-1 break-words ${label === "Name" ? "text-2xl font-extrabold" : "text-sm font-semibold"}`}
                >
                  {label === "Access" ? (
                    <Badge tone="success">{value}</Badge>
                  ) : (
                    value
                  )}
                </dd>
              </div>
            ))}
            <div>
              <dt className="text-xs font-semibold text-muted-foreground">
                Status
              </dt>
              <dd className="mt-1">
                <Badge tone="success">{profile.status}</Badge>
              </dd>
            </div>
          </dl>
        </Panel>
      </div>
      <div className="grid min-w-0 gap-6">
        <Panel
          title="Change password"
          description={`Use at least ${PASSWORD_MIN} characters. You will sign in again after changing it.`}
        >
          <form onSubmit={change} className="grid gap-5 px-6 pb-6">
            <IconBadge icon={LockKeyhole} />
            <Field label="Current password" id="current-password">
              <Input
                id="current-password"
                name="current_password"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field label="New password" id="new-password">
              <Input
                id="new-password"
                name="new_password"
                type="password"
                minLength={PASSWORD_MIN}
                maxLength={PASSWORD_MAX}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Confirm new password" id="confirm-password">
              <Input
                id="confirm-password"
                name="confirm"
                type="password"
                minLength={PASSWORD_MIN}
                maxLength={PASSWORD_MAX}
                autoComplete="new-password"
                required
              />
            </Field>
            <Button type="submit" disabled={busy} className="justify-self-end">
              {busy ? "Submitting…" : "Update password"}
            </Button>
          </form>
        </Panel>
        {message && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl bg-soft-red p-4 text-sm font-semibold text-soft-red-ink"
          >
            <CircleAlert aria-hidden className="mt-px size-[18px] shrink-0" />
            <p className="min-w-0 break-words">{message}</p>
          </div>
        )}
        <section className="ti-card flex flex-wrap items-center gap-4 p-6">
          <IconBadge icon={Palette} tone="blue" />
          <div className="min-w-0 flex-[1_1_220px]">
            <h2 className="text-[17px] font-extrabold">Theme</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Current theme: {themeName(savedTheme)}.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => setThemeOpen(true)}
          >
            <Palette aria-hidden />
            Change theme
          </Button>
        </section>
        <section className="ti-card flex flex-wrap items-center gap-4 p-6">
          <IconBadge icon={LogOut} tone="red" />
          <div className="min-w-0 flex-[1_1_220px]">
            <h2 className="text-[17px] font-extrabold">Session security</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Sign out on every device. Your next sign in will require the
              applicable verification steps.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={onLogout}
            >
              <LogOut aria-hidden />
              Sign out
            </Button>
            <Button
              variant="outline"
              className="border-destructive text-destructive hover:bg-soft-red"
              disabled={busy}
              onClick={() => action("/auth/logout-all", {})}
            >
              Sign out of all sessions
            </Button>
          </div>
        </section>
      </div>
      <ThemeDialog open={themeOpen} onOpenChange={setThemeOpen} />
      <Dialog
        open={confirmRemove}
        onOpenChange={(open) => !removing && setConfirmRemove(open)}
        title="Remove your profile photo?"
      >
        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={removing}
            onClick={() => setConfirmRemove(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-destructive text-destructive hover:bg-soft-red"
            disabled={removing}
            onClick={removePhoto}
          >
            {removing ? "Removing…" : "Remove photo"}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
