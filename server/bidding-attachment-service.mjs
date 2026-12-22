/**
 * 招投标成果附件：学生上传 Word/PDF 成果文件 → 对象存储，按 key 持久化、按需生成签名 URL。
 * 对应工单要求：01 投标决策《投标决策书》、03 商务标编制《投标商务文件》（attachmentRequired 的任务）。
 */

import { S3Storage } from "coze-coding-dev-sdk";

export class BiddingAttachmentError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// 类型白名单：Word / PDF；大小上限 20MB
const ALLOWED_EXTENSIONS = new Set(["doc", "docx", "pdf"]);
const MAX_SIZE_BYTES = 20 * 1024 * 1024;

const storage = new S3Storage({
  endpointUrl: process.env.COZE_BUCKET_ENDPOINT_URL,
  accessKey: "",
  secretKey: "",
  bucketName: process.env.COZE_BUCKET_NAME,
  region: "cn-beijing",
});

function sanitizeFileName(raw) {
  const name = String(raw || "").trim();
  if (!name) throw new BiddingAttachmentError(400, "缺少文件名");
  const ext = name.includes(".") ? name.split(".").pop().toLowerCase() : "";
  if (!ALLOWED_EXTENSIONS.has(ext)) throw new BiddingAttachmentError(400, "仅支持 Word（doc/docx）或 PDF 文件");
  return { name, ext };
}

// 上传成果文件到对象存储，返回 { key, name, size }（key 为 SDK 返回的实际存储键，必须持久化它）
export async function storeBiddingAttachment({ userId, taskId, fileName, buffer }) {
  const { name, ext } = sanitizeFileName(fileName);
  const size = buffer?.length || 0;
  if (!size) throw new BiddingAttachmentError(400, "文件内容为空");
  if (size > MAX_SIZE_BYTES) throw new BiddingAttachmentError(400, "文件过大，最大支持 20MB");
  // 生产排障：对象存储环境变量缺失时给出明确文案（而非 S3 SDK 的底层报错）
  if (!process.env.COZE_BUCKET_ENDPOINT_URL || !process.env.COZE_BUCKET_NAME) {
    console.error(`[bidding-upload] storage env missing: endpoint=${Boolean(process.env.COZE_BUCKET_ENDPOINT_URL)} bucket=${Boolean(process.env.COZE_BUCKET_NAME)}`);
    throw new BiddingAttachmentError(503, "成果存储服务未配置，请联系管理员");
  }
  const contentType = ext === "pdf" ? "application/pdf" : "application/msword";
  // key 建议名：bidding-attachments/<taskId>/<userId>/<文件名>（SDK 会加 UUID 前缀防冲突）
  try {
    const key = await storage.uploadFile({
      fileContent: buffer,
      fileName: `bidding-attachments/${taskId}/${userId}/${name}`,
      contentType,
    });
    return { key, name, size };
  } catch (error) {
    console.error(`[bidding-upload] S3 uploadFile failed: user=${userId} task=${taskId} size=${size} err=${error instanceof Error ? error.message : String(error)}`);
    throw new BiddingAttachmentError(502, "成果文件存储失败，请稍后重试");
  }
}

// 按 key 生成签名下载 URL（持久化只存 key，URL 按需生成；有效期 1 天）
export async function biddingAttachmentUrl(key) {
  return storage.generatePresignedUrl({ key: String(key || ""), expireTime: 86400 });
}

export { MAX_SIZE_BYTES as BIDDING_ATTACHMENT_MAX_SIZE };
