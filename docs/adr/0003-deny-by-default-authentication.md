# Deny-by-default authentication, no public registration

Authentication is checked by one middleware mounted in `createApp` before every route except an explicit public list: `GET /health` and `POST /auth/login`. Any router added after it is protected without doing anything, and an anonymous request to any other path, including one that does not exist, gets `401` rather than `404`, so the API does not reveal its routes to anonymous clients. By default a protected endpoint is open to every authenticated User. Endpoints only for Admins must say so explicitly.

There is deliberately no public registration endpoint: this is an internal tool, and open sign-up would let anyone on the network become a User. Users are created by an Admin through the API or with the `npm run user:create` CLI command, which is also how the first Admin is created.
