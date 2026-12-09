module.exports = {
  apps: [
    {
      name: "placely",
      script: "node_modules/.bin/next",
      args: "start -p 3000",
      cwd: "/home/ubuntu/Placely",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      max_memory_restart: "750M",
      exp_backoff_restart_delay: 1000,
      max_restarts: 10,
      min_uptime: "15s",
      kill_timeout: 10000,
      listen_timeout: 10000,
      merge_logs: true,
      time: true,
      env_production: {
        NODE_ENV: "production",
        PORT: 3000,
      },
    },
  ],
};
