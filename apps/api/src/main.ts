import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app';
import { SafeErrors } from './core';
import { configureMetrics, monitorErrors, reportOperationalError } from './observability';

export function configure(app: INestApplication) {
  const proxy = process.env.TRUST_PROXY?.trim();
  if (proxy) {
    const value = /^\d+$/.test(proxy) ? Number(proxy) : proxy.split(',').map((part) => part.trim());
    (app as NestExpressApplication).set('trust proxy', value);
  }
  const origins =
    process.env.CORS_ORIGINS?.split(',')
      .map((value) => value.trim())
      .filter(Boolean) ?? [];
  app.use(helmet());
  configureMetrics(app);
  app.enableCors({ origin: origins });
  app.useGlobalFilters(new SafeErrors());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      disableErrorMessages: true,
    }),
  );
}

async function main() {
  monitorErrors();
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn'],
    abortOnError: false,
  });
  configure(app);
  app.enableShutdownHooks();
  const options = new DocumentBuilder()
    .setTitle('ehson.uz API')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup(
    'docs',
    app,
    () => SwaggerModule.createDocument(app, options),
    {
      customCss: '.swagger-ui .topbar { display: none }',
    },
  );
  await app.listen(
    Number(process.env.PORT ?? 3001),
    process.env.HOST ?? '127.0.0.1',
  );
}

if (require.main === module)
  void main().catch(() => {
    reportOperationalError('api-startup-failed');
    process.stderr.write(
      JSON.stringify({ event: 'api-startup-failed' }) + '\n',
    );
    process.exitCode = 1;
  });
