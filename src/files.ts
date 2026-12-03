import { open } from "node:fs/promises";

export async function readBounded(filename: string, maximum: number): Promise<Buffer> {
  const file = await open(filename, "r");
  try {
    const metadata = await file.stat();
    if (!metadata.isFile() || metadata.size > maximum) {
      throw new Error("File is not a regular file within the size limit.");
    }
    const data = Buffer.allocUnsafe(metadata.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset, offset);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    if (offset !== metadata.size) throw new Error("File changed while being read. Retry.");
    return data.subarray(0, offset);
  } finally {
    await file.close();
  }
}
