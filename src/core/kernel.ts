/**
 * Núcleo puro da camada Core: só tipos, Either, falhas, enums e helpers sem
 * dependência de navegador, React ou Firebase.
 *
 * `src/domain` importa daqui (e não do barrel `@/core`) para poder ser
 * reaproveitado fora do Next, como no console Angular em `angular/`.
 */

export * from './either/either';
export * from './errors/failures';
export * from './errors/exceptions';
export * from './usecase/usecase';
export * from './enums/enums';
export * from './types/advanced-types';
