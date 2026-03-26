import { HttpInterceptorFn } from '@angular/common/http';

const AUTH_TOKEN_KEY = 'sredio_auth_token';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);

  if (!token) {
    return next(req);
  }

  const nextReq = req.clone({
    setHeaders: {
      Authorization: `Bearer ${token}`,
    },
  });

  return next(nextReq);
};
