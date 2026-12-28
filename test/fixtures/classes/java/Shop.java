package shop;

import java.util.List;

public class Shop extends Store implements Openable, Closeable {
    private final List<Item> items;
    protected String name;
    public static int COUNT = 0;

    public Shop(String name) {
        this.name = name;
    }

    public Item find(String sku, int qty) {
        return null;
    }

    private static void reset() {}
}

abstract class Store {
    public abstract void open();
}

interface Openable {
    void open();
}

interface Closeable {
    void close();
}

class Item {
    String sku;
}

enum Kind { FOOD, TECH }
