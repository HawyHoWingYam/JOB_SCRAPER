class PrefixedRedis:
    """Real Redis operations confined to unique test-owned stream keys."""

    def __init__(self, client, prefix):
        self.client = client
        self.prefix = prefix

    def xadd(self, key, fields):
        return self.client.xadd(self.prefix + key, fields)

    def xgroup_create(self, key, group, **kwargs):
        return self.client.xgroup_create(self.prefix + key, group, **kwargs)

    def xreadgroup(self, group, consumer, streams, **kwargs):
        return self.client.xreadgroup(
            group,
            consumer,
            {self.prefix + key: value for key, value in streams.items()},
            **kwargs,
        )

    def xack(self, key, group, message):
        return self.client.xack(self.prefix + key, group, message)

    def xautoclaim(self, key, group, consumer, **kwargs):
        return self.client.xautoclaim(self.prefix + key, group, consumer, **kwargs)
