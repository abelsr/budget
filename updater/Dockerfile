# In-app updater (compose profile "updater"). The docker CLI image already
# ships the compose plugin; git runs the update, su-exec drops to the
# repository owner for git, bash runs scripts/backup.sh.
FROM docker:29.10-cli

RUN apk add --no-cache bash git python3 su-exec

COPY updater.py /usr/local/bin/updater.py

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=3)"

ENTRYPOINT ["python3", "-u", "/usr/local/bin/updater.py"]
