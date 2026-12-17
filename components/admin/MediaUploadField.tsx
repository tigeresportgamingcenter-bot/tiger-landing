"use client";

import Image from "next/image";
import { useEffect, useId, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isStudioMediaSrc, studioMediaObjectName } from "@/lib/cms/validation";
import { adminInput, adminLabel } from "./styles";

const imageBuckets = ["hero", "branches", "community", "hall-of-fame", "members"] as const;
const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const allowedVideoTypes = ["video/mp4", "video/webm"] as const;

type MediaKind = "image" | "video";

interface MediaUploadFieldProps {
  name: string;
  label: string;
  kind: MediaKind;
  resource: string;
  currentUrl?: string;
  required?: boolean;
}

function extensionFor(file: File) {
  if (file.type === "image/jpeg") return "jpg";
  if (file.type === "image/png") return "png";
  if (file.type === "image/webp") return "webp";
  if (file.type === "video/mp4") return "mp4";
  if (file.type === "video/webm") return "webm";
  return "bin";
}

function defaultImageBucket(resource: string) {
  if (resource === "branches") return "branches";
  if (resource === "tournaments") return "hall-of-fame";
  if (resource === "hall_of_fame_members") return "members";
  if (resource === "promotions") return "community";
  if (resource === "site_images") return "hero";
  return "community";
}

function imageBucketFromForm(resource: string, form: HTMLFormElement | null) {
  if (resource !== "gallery_items") return defaultImageBucket(resource);
  const bucket = new FormData(form ?? undefined).get("bucket");
  return typeof bucket === "string" && imageBuckets.includes(bucket as (typeof imageBuckets)[number]) ? bucket : "community";
}

export function MediaUploadField({ name, label, kind, resource, currentUrl = "", required }: MediaUploadFieldProps) {
  const inputId = useId();
  const [url, setUrl] = useState(currentUrl);
  const [status, setStatus] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const isImage = kind === "image";

  const [local, setLocal] = useState("");
  useEffect(() => {
    if (!isImage || !url.startsWith("studio:")) {
      setLocal("");
      return;
    }
    let cancelled = false;
    const path = url.slice(7);
    let blob = "";
    void createClient()
      .storage.from("studio-drafts")
      .download(path)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          setStatus("Không tải được ảnh nháp.");
          return;
        }
        blob = URL.createObjectURL(data);
        setLocal(blob);
      });
    return () => {
      cancelled = true;
      if (blob) URL.revokeObjectURL(blob);
    };
  }, [url, isImage]);
  const shown = url.startsWith("studio:") ? local : url;
  useEffect(() => {
    const handle = setTimeout(
      () =>
        document
          .getElementById(inputId)
          ?.closest("form")
          ?.dispatchEvent(new Event("input", { bubbles: true })),
      0,
    );
    return () => clearTimeout(handle);
  }, [shown, inputId]);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const control = event.currentTarget;
    const file = control.files?.[0];
    if (!file) return;

    const acceptedTypes = isImage ? allowedImageTypes : allowedVideoTypes;
    const maxSize = isImage ? 5 * 1024 * 1024 : resource === "site_images" ? 12 * 1024 * 1024 : 25 * 1024 * 1024;
    if (!acceptedTypes.includes(file.type as never) || file.size > maxSize) {
      setStatus(
        isImage ? "Ảnh phải là JPEG/PNG/WebP và tối đa 5MB." : `Video phải là MP4/WebM và tối đa ${resource === "site_images" ? 12 : 25}MB.`,
      );
      control.value = "";
      return;
    }

    control.dataset.busy = "1";
    setIsUploading(true);
    setStatus("Đang upload lên Supabase Storage...");
    try {
      const form = control.closest("form");
      const bucket = isImage ? imageBucketFromForm(resource, form) : "videos";
      const objectPath = `${resource}/${name}/${Date.now()}-${crypto.randomUUID()}.${extensionFor(file)}`;
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Vui lòng đăng nhập lại.");
      const path = user.id + "/" + bucket + "/" + objectPath;
      const { error } = await supabase.storage.from("studio-drafts").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "0" });
      if (error) throw error;
      setUrl("studio:" + path);
      setStatus("Đã tải lên kho riêng. Lưu nháp để giữ tệp riêng tư.");
      if (!isImage) {
        const providerSelect = form?.querySelector<HTMLSelectElement>('select[name="video_provider"]');
        if (providerSelect) providerSelect.value = "upload";
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Upload thất bại. Vui lòng thử lại.");
    } finally {
      delete control.dataset.busy;
      setIsUploading(false);
      control.value = "";
    }
  }

  const compact = name.startsWith("top_") || name === "album_image" || name === "recap_cover";
  const previewSafe =
    shown.startsWith("blob:") || url.startsWith("/images/") || studioMediaObjectName(url) !== null || /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(url);
  if (compact)
    return (
      <div className="space-y-2 md:col-span-2">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative grid h-24 w-32 cursor-pointer place-items-center overflow-hidden rounded-lg border border-dashed border-violet-300/60 bg-ground text-sm text-violet-200">
            {previewSafe ? <Image src={shown} alt={label} fill sizes="128px" unoptimized={isStudioMediaSrc(shown)} className="object-contain" /> : "+ Tải ảnh"}
            <input
              aria-label={label}
              disabled={isUploading}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
          <div className="grid gap-1 text-sm">
            <b>{label}</b>
            <span className="text-xs text-zinc-400">JPG, PNG, WebP · tối đa 5 MB</span>
            {url ? (
              <button
                type="button"
                className="text-left text-violet-200"
                onClick={(event) => {
                  const parent = event.currentTarget.closest("form");
                  setUrl("");
                  setStatus(null);
                  setTimeout(() => parent?.dispatchEvent(new Event("input", { bubbles: true })), 0);
                }}
              >
                Gỡ ảnh
              </button>
            ) : null}
          </div>
        </div>
        <details>
          <summary className="cursor-pointer text-xs text-zinc-400">Dán liên kết ảnh</summary>
          <input
            aria-label={label + " · URL"}
            className={adminInput}
            id={inputId}
            data-preview={local}
            name={name}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
        </details>
        {status ? (
          <p role="status" className="text-sm text-violet-200">
            {status}
          </p>
        ) : null}
      </div>
    );
  return (
    <label className={`${adminLabel} md:col-span-2`} htmlFor={inputId}>
      {label}
      {isImage &&
      (shown.startsWith("blob:") ||
        url.startsWith("/images/") ||
        /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(url)) ? (
        <span className="relative mt-2 block aspect-[16/7] max-w-md overflow-hidden rounded-lg bg-ground">
          <Image src={shown} alt="Ảnh hiện tại" fill sizes="448px" className="object-contain" />
        </span>
      ) : null}
      <input
        id={inputId}
        name={name}
        type={isImage ? "text" : "url"}
        value={url}
        onChange={(event) => setUrl(event.target.value)}
        required={required && !url}
        placeholder={isImage ? "Dán URL ảnh hoặc upload file bên dưới" : "YouTube, Facebook hoặc URL video ngoài"}
        className={`${adminInput} mt-2`}
      />
      <input
        type="file"
        aria-label={"Tải tệp · " + label}
        accept={isImage ? "image/jpeg,image/png,image/webp" : "video/mp4,video/webm"}
        disabled={isUploading}
        onChange={handleFileChange}
        className={`${adminInput} mt-2 h-auto py-2.5 file:mr-3 file:rounded-md file:border-0 file:bg-accent file:px-3 file:py-2 file:text-sm file:font-bold file:text-ground disabled:cursor-not-allowed disabled:opacity-60`}
      />
      <span className="mt-1 block text-[13px] font-normal text-zinc-400">
        {isImage
          ? "JPEG, PNG hoặc WebP, tối đa 5MB."
          : `MP4 hoặc WebM, tối đa ${resource === "site_images" ? 12 : 25}MB. File được upload trực tiếp lên Supabase, không đi qua Vercel.`}
      </span>
      {status ? (
        <span className="mt-1 block text-[13px] font-normal text-[#d9b3ff]" role="status">
          {status}
        </span>
      ) : null}
    </label>
  );
}
