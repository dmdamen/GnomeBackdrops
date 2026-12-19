# Dev/test image: all tooling runs here, nothing is installed on the host.
FROM registry.fedoraproject.org/fedora:45
RUN dnf install -y --setopt=install_weak_deps=False \
        gjs gdk-pixbuf2 glib2-devel libsoup3 lcov zip git-core nodejs npm procps-ng \
    && dnf clean all
# Lint (ESLint, GNOME Shell style) and mutation testing (Stryker). /node_modules links to them so
# /src/eslint.config.mjs resolves its imports without a node_modules folder in the checkout.
WORKDIR /opt/js
RUN npm install --no-fund --no-audit \
        eslint@9 @eslint/js@9 @stylistic/eslint-plugin@4 globals@16 @stryker-mutator/core@9 \
    && npm cache clean --force && ln -s /opt/js/node_modules /node_modules
WORKDIR /src
