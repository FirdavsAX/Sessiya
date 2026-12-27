import { createHash, createHmac } from "node:crypto";

export interface PresignInput {
  method: "GET" | "PUT";
  /** Full object URL without a query */
  url: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  /** Start of the validity; also the signing time */
  at: Date;
  expiresSeconds: number;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const hmac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s).digest();

/** An S3 presigned URL (AWS Signature Version 4 in the query), which R2 accepts. */
export function presign(input: PresignInput): string {
  const { method, accessKeyId, secretAccessKey, region, at, expiresSeconds } = input;
  const url = new URL(input.url);
  const stamp = at.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${stamp.slice(0, 8)}/${region}/s3/aws4_request`;
  // Already in the byte order the signature needs
  const query = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${accessKeyId}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(expiresSeconds)],
    ["X-Amz-SignedHeaders", "host"],
  ]
    .map(([k, v]) => `${k}=${encodeURIComponent(v!)}`)
    .join("&");
  const canonical = [method, url.pathname, query, `host:${url.host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256(canonical)].join("\n");
  const key = scope.split("/").reduce<string | Buffer>((k, part) => hmac(k, part), `AWS4${secretAccessKey}`);
  return `${url.origin}${url.pathname}?${query}&X-Amz-Signature=${hmac(key, toSign).toString("hex")}`;
}
