from abc import ABC, abstractmethod
from enum import Enum


class Status(Enum):
    ACTIVE = 1
    CLOSED = 2


class Repository(ABC):
    @abstractmethod
    def save(self, order: "Order") -> None: ...


class Customer:
    name: str

    def __init__(self, name: str):
        self.name = name


class Order:
    total: float = 0.0

    def __init__(self, customer: Customer, status: Status):
        self.customer = customer
        self._status = status
        self.__secret = 1

    def close(self) -> bool:
        return True

    @staticmethod
    def build(customer: Customer) -> "Order":
        return Order(customer, Status.ACTIVE)


class SqlRepository(Repository):
    def save(self, order: Order) -> None:
        pass
