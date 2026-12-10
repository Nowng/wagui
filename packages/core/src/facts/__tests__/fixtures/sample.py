"""Sample module exercising the stdlib-ast extractor."""

import os


@staticmethod
def decorated(x):
    return x + 1     


async def fetch(url):
    return await resolve(url)


def outer():
    def inner():
        return 2
    return inner()


class Config:
    def load(self, path):
        return os.path.exists(path)

    def save(self):
        return True
