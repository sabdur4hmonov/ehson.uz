import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Global, Injectable, Module, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { audit } from './core';
import type { UploadDto } from './dto';

@Injectable()
export class Storage {
  private readonly bucket = process.env.S3_PRIVATE_BUCKET ?? 'ehson-private';
  private readonly config = {
    endpoint: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
    requestChecksumCalculation: 'WHEN_REQUIRED' as const,
    region: process.env.S3_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials:
      process.env.S3_ACCESS_KEY && process.env.S3_SECRET_KEY
        ? {
            accessKeyId: process.env.S3_ACCESS_KEY,
            secretAccessKey: process.env.S3_SECRET_KEY,
          }
        : undefined,
  };
  private readonly client = new S3Client(this.config);
  private readonly signingClient = process.env.S3_SIGNING_ENDPOINT
    ? new S3Client({ ...this.config, endpoint: process.env.S3_SIGNING_ENDPOINT })
    : this.client;

  constructor() {
    if (
      process.env.NODE_ENV === 'production' &&
      (!process.env.S3_ENDPOINT ||
        !process.env.S3_ACCESS_KEY ||
        !process.env.S3_SECRET_KEY)
    ) {
      throw new Error('S3_CONFIG_REQUIRED');
    }
  }

  async ready() {
    await this.client.send(
      new HeadBucketCommand({ Bucket: this.bucket }),
      { abortSignal: AbortSignal.timeout(2000) },
    );
  }

  async put(key: string, contentType: string, contentLength: number) {
    const url = await getSignedUrl(
      this.signingClient,
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ContentType: contentType,
        ContentLength: contentLength,
        IfNoneMatch: '*',
      }),
      {
        expiresIn: 300,
        signableHeaders: new Set([
          'content-type',
          'content-length',
          'if-none-match',
        ]),
      },
    );
    return {
      url,
      method: 'PUT',
      expiresIn: 300,
      headers: { 'Content-Type': contentType, 'If-None-Match': '*' },
    };
  }

  async documentUpload(
    tx: Prisma.TransactionClient,
    campaignId: string,
    actorId: string,
    dto: UploadDto,
  ) {
    const storageKey = 'documents/' + campaignId + '/' + randomUUID();
    const target = await this.put(storageKey, dto.contentType, dto.contentLength);
    const doc = await tx.campaignDocument.create({
      data: { campaignId, type: dto.type, storageKey },
    });
    await audit(tx, 'DOCUMENT_UPLOAD', doc.id, actorId);
    return { id: doc.id, ...target };
  }

  async check(key: string) {
    const object = await this.client
      .send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }))
      .catch((error: unknown) => {
        if (
          typeof error === 'object' &&
          error !== null &&
          '$metadata' in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode ===
            404
        )
          throw new NotFoundException('UPLOAD_MISSING');
        throw error;
      });
    if (!object.ContentLength) throw new NotFoundException('UPLOAD_MISSING');
  }

  get(key: string) {
    return getSignedUrl(
      this.signingClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: 'attachment',
        ResponseContentType: 'application/octet-stream',
      }),
      { expiresIn: 300 },
    );
  }

  async delete(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

@Global()
@Module({ providers: [Storage], exports: [Storage] })
export class StorageModule {}
