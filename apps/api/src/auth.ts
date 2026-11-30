import {
  Body,
  CanActivate,
  Controller,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Get,
  Global,
  Injectable,
  Module,
  Post,
  SetMetadata,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ApiBearerAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createHmac, randomInt, randomUUID } from 'node:crypto';
import { IsString, Length, Matches } from 'class-validator';
import { Actor, Cache, Database, devOnly, requiredSecret } from './core';

const accessSeconds = 900;
const refreshSeconds = 30 * 24 * 3600;
const routeRoles = Symbol('roles');
const open = Symbol('open');
export const Public = () => SetMetadata(open, true);
export const Roles = (...roles: Actor['roles']) =>
  SetMetadata(routeRoles, roles);
type RouteTarget = ReturnType<ExecutionContext['getHandler']>;
export function accessPolicy(
  reflector: Reflector,
  sources: [RouteTarget, RouteTarget],
) {
  return {
    isPublic: reflector.getAllAndOverride<boolean>(open, sources) ?? false,
    roles: reflector.getAllAndOverride<Actor['roles']>(routeRoles, sources),
  };
}
export const CurrentActor = createParamDecorator(
  (_data, context: ExecutionContext): Actor | undefined =>
    context.switchToHttp().getRequest<{ actor?: Actor }>().actor,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly db: Database,
  ) {}

  async canActivate(context: ExecutionContext) {
    const { isPublic, roles } = accessPolicy(this.reflector, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context
      .switchToHttp()
      .getRequest<{ headers: { authorization?: string }; actor?: Actor }>();
    const authorization = request.headers.authorization;
    if (!authorization && isPublic) return true;
    const match = authorization?.match(/^Bearer (\S+)$/i);
    if (!match) throw new UnauthorizedException('AUTH_REQUIRED');
    let subject: string;
    try {
      const claims = await this.jwt.verifyAsync<{ sub: string; kind: string }>(
        match[1],
      );
      if (claims.kind !== 'access') throw new Error();
      subject = claims.sub;
    } catch {
      throw new UnauthorizedException('AUTH_REQUIRED');
    }
    const actor = await this.db.user.findUnique({
      where: { id: subject },
      select: { id: true, roles: true, myidVerified: true },
    });
    if (!actor) throw new UnauthorizedException('AUTH_REQUIRED');
    if (roles && !actor.roles.some((role) => roles.includes(role)))
      throw new ForbiddenException('ROLE_REQUIRED');
    request.actor = actor;
    return true;
  }
}

export abstract class SmsProvider {
  abstract sendOtp(phone: string, code: string): Promise<void>;
}
export abstract class MyIdProvider {
  abstract verify(token: string): Promise<boolean>;
}

@Injectable()
export class MockSmsProvider implements SmsProvider {
  async sendOtp(_phone: string, code: string) {
    devOnly();
    if (process.env.NODE_ENV === 'development')
      process.stdout.write(JSON.stringify({ event: 'mock-otp', code }) + '\n');
  }
}

@Injectable()
export class EskizSmsProvider implements SmsProvider {
  // TODO: Implement the Eskiz gateway after onboarding.
  async sendOtp(): Promise<never> {
    throw new ServiceUnavailableException('SMS_PROVIDER_UNAVAILABLE');
  }
}

@Injectable()
export class MockMyIdProvider implements MyIdProvider {
  async verify(token: string) {
    devOnly();
    return token === 'mock-identity-confirmed';
  }
}

class PhoneDto {
  @ApiProperty() @Matches(/^\+998\d{9}$/) phone!: string;
}
class OtpDto extends PhoneDto {
  @ApiProperty() @Matches(/^\d{6}$/) code!: string;
}
class RefreshDto {
  @ApiProperty() @IsString() @Length(36, 100) refreshToken!: string;
}
class IdentityDto {
  @ApiProperty() @IsString() @Length(1, 512) token!: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly cache: Cache,
    private readonly db: Database,
    private readonly jwt: JwtService,
    private readonly sms: SmsProvider,
    private readonly myId: MyIdProvider,
  ) {}

  private digest(value: string) {
    return createHmac('sha256', requiredSecret('JWT_SECRET'))
      .update(value)
      .digest('hex');
  }

  async requestOtp(phone: string) {
    devOnly();
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const id = this.digest('phone:' + phone);
    if (await this.cache.redis.set('otp-cooldown:' + id, '1', 'EX', 60, 'NX')) {
      await this.cache.redis
        .multi()
        .set('otp:' + id, this.digest('otp:' + phone + ':' + code), 'EX', 300)
        .del('otp-failures:' + id)
        .exec();
      await this.sms.sendOtp(phone, code);
    }
    return { accepted: true };
  }

  async login(phone: string, code: string) {
    devOnly();
    const id = this.digest('phone:' + phone);
    const matched = await this.cache.redis.eval(
      `
      local expected = redis.call("GET", KEYS[1])
      if not expected then return 0 end
      if expected == ARGV[1] then
        redis.call("DEL", KEYS[1], KEYS[2])
        return 1
      end
      local tries = redis.call("INCR", KEYS[2])
      if tries == 1 then redis.call("EXPIRE", KEYS[2], 300) end
      if tries >= 5 then redis.call("DEL", KEYS[1], KEYS[2]) end
      return 0
    `,
      2,
      'otp:' + id,
      'otp-failures:' + id,
      this.digest('otp:' + phone + ':' + code),
    );

    if (matched !== 1) throw new UnauthorizedException('INVALID_OTP');
    const user = await this.db.user.upsert({
      where: { phone },
      update: {},
      create: { phone, name: 'Ehson', roles: ['DONOR', 'BENEFICIARY'] },
    });
    return this.issue(user.id);
  }

  async refresh(token: string) {
    const id = await this.cache.redis.getdel('refresh:' + this.digest(token));
    if (!id || !(await this.db.user.count({ where: { id } })))
      throw new UnauthorizedException('INVALID_REFRESH');
    return this.issue(id);
  }

  async revoke(token: string) {
    await this.cache.redis.del('refresh:' + this.digest(token));
    return { revoked: true };
  }

  async identity(actor: Actor, token: string) {
    if (!(await this.myId.verify(token)))
      throw new ForbiddenException('IDENTITY_UNVERIFIED');
    await this.db.user.update({
      where: { id: actor.id },
      data: { myidVerified: true },
    });
    return { verified: true };
  }

  private async issue(id: string) {
    const refreshToken = randomUUID();
    await this.cache.redis.set(
      'refresh:' + this.digest(refreshToken),
      id,
      'EX',
      refreshSeconds,
    );
    return {
      accessToken: await this.jwt.signAsync({ sub: id, kind: 'access' }),
      refreshToken,
      expiresIn: accessSeconds,
    };
  }
}

@ApiTags('auth')
@Controller('auth')
class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('otp')
  request(@Body() dto: PhoneDto) {
    return this.auth.requestOtp(dto.phone);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  login(@Body() dto: OtpDto) {
    return this.auth.login(dto.phone, dto.code);
  }

  @Public()
  @Post('refresh')
  refresh(@Body() dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  @Public()
  @Post('revoke')
  revoke(@Body() dto: RefreshDto) {
    return this.auth.revoke(dto.refreshToken);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentActor() actor: Actor) {
    return actor;
  }

  @ApiBearerAuth()
  @Post('myid')
  identity(@CurrentActor() actor: Actor, @Body() dto: IdentityDto) {
    return this.auth.identity(actor, dto.token);
  }
}

@Global()
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: requiredSecret('JWT_SECRET'),
        signOptions: {
          expiresIn: accessSeconds,
          issuer: 'ehson.uz',
          audience: 'ehson.uz',
          algorithm: 'HS256',
        },
        verifyOptions: {
          issuer: 'ehson.uz',
          audience: 'ehson.uz',
          algorithms: ['HS256'],
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthGuard,
    {
      provide: SmsProvider,
      useFactory: (): SmsProvider => {
        switch (process.env.SMS_PROVIDER ?? 'mock') {
          case 'mock': return new MockSmsProvider();
          case 'eskiz': return new EskizSmsProvider();
          default: throw new Error('INVALID_SMS_PROVIDER');
        }
      },
    },
    { provide: MyIdProvider, useClass: MockMyIdProvider },
  ],
  exports: [AuthGuard, JwtModule],
})
export class AuthModule {}
