export default function install(Twig) {
  Twig.extendFunction('greeting', () => 'Hello');
  Twig.extendFilter('shout', (value) => value.toUpperCase() + '!');
}
