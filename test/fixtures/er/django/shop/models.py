from django.db import models


class Stamped(models.Model):
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        abstract = True


class Author(Stamped):
    name = models.CharField(max_length=100, unique=True)


class Book(Stamped):
    title = models.CharField(max_length=200)
    author = models.ForeignKey(Author, on_delete=models.CASCADE)
    editor = models.ForeignKey(
        'shop.Author',
        null=True,
        on_delete=models.SET_NULL,
        related_name='edited',
    )
    tags = models.ManyToManyField('Tag')


class Tag(models.Model):
    code = models.SlugField(primary_key=True)
