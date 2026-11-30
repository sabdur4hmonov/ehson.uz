import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_flutter/hive_flutter.dart';

import 'store.dart';

typedef Json = Map<String, dynamic>;

final apiProvider = Provider<Api>((ref) {
  const url = String.fromEnvironment(
    'API_URL',
    defaultValue: 'http://10.0.2.2:3001',
  );
  return Api(
    Dio(
      BaseOptions(
        baseUrl: url,
        connectTimeout: const Duration(seconds: 4),
        receiveTimeout: const Duration(seconds: 8),
      ),
    ),
    ref.watch(cache),
  );
});

class Api {
  Api(this.dio, this.cache);
  final Dio dio;
  final Box<dynamic> cache;
  String? _access;
  String? _refresh;

  Uri paymentUri(String link, String locale) {
    var uri = Uri.parse(link);
    if (uri.path.startsWith('/donations/mock/') &&
        (uri.host == 'localhost' || uri.host == '127.0.0.1')) {
      final base = Uri.parse(dio.options.baseUrl);
      uri = uri.replace(scheme: base.scheme, host: base.host, port: base.port);
    }
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      throw const FormatException();
    }
    return uri.replace(
      queryParameters: {...uri.queryParameters, 'lang': locale},
    );
  }

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? query,
    bool cacheable = true,
  }) async {
    final key = Uri(
      path: path,
      queryParameters: query?.map((key, value) => MapEntry(key, '$value')),
    ).toString();
    try {
      final data = (await dio.get<T>(path, queryParameters: query)).data as T;
      if (cacheable) {
        await cache.put(key, {
          'at': DateTime.now().millisecondsSinceEpoch,
          'value': data,
        });
      }
      return data;
    } on DioException catch (error) {
      final value = cacheable ? cache.get(key) : null;
      if (error.response == null &&
          value is Map &&
          DateTime.now().millisecondsSinceEpoch - (value['at'] as int) <
              86400000) {
        final cached = value['value'];
        if (cached is Map) return Map<String, dynamic>.from(cached) as T;
        return cached as T;
      }
      rethrow;
    }
  }

  Future<Json> post(String path, Json data, {bool withSession = false}) async {
    if (!withSession) return (await dio.post<Json>(path, data: data)).data!;
    return _withSession((options) async {
      return (await dio.post<Json>(path, data: data, options: options)).data!;
    });
  }

  Future<T> privateGet<T>(String path) => _withSession((options) async {
    return (await dio.get<T>(path, options: options)).data as T;
  });

  Future<void> privateDelete(String path) => _withSession((options) async {
    await dio.delete<void>(path, options: options);
  });

  Future<Json> privateMultipart(
    String path,
    FormData Function() payload, {
    CancelToken? cancelToken,
  }) => _withSession((options) async {
    final response = await dio.post<Json>(
      path,
      data: payload(),
      options: options.copyWith(followRedirects: false),
      cancelToken: cancelToken,
    );
    return response.data!;
  });

  Future<List<int>> privateDownload(
    String path, {
    Map<String, String>? query,
  }) => _withSession((options) async {
    final response = await dio.get<List<int>>(
      path,
      queryParameters: query,
      options: options.copyWith(responseType: ResponseType.bytes),
    );
    return response.data!;
  });

  Future<T> _withSession<T>(Future<T> Function(Options) request) async {
    try {
      return await request(_options(_access));
    } on DioException catch (error) {
      if (error.response?.statusCode != 401 || _refresh == null) rethrow;
      final result = await post('/auth/refresh', {'refreshToken': _refresh});
      _readSession(result);
      return request(_options(_access));
    }
  }

  Options _options(String? token) =>
      Options(headers: {if (token != null) 'Authorization': 'Bearer $token'});

  Future<void> login(String phone, String code) async {
    _readSession(await post('/auth/login', {'phone': phone, 'code': code}));
  }

  void _readSession(Json data) {
    _access = data['accessToken'] as String;
    _refresh = data['refreshToken'] as String;
  }

  Future<void> logout() async {
    final refresh = _refresh;
    _refresh = null;
    _access = null;
    if (refresh != null) await post('/auth/revoke', {'refreshToken': refresh});
  }
}
